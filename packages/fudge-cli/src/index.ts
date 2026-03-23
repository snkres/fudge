#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import prompts from 'prompts';
import { defineCommand, runMain } from 'citty';

import { FudgeConfigError, loadFudgeConfig, resolvePluginRegistry } from 'fudge';

async function ensureNonEmpty(promptText: string, initialValue?: string): Promise<string> {
  const result = await prompts({
    type: 'text',
    name: 'value',
    message: promptText,
    initial: initialValue,
  });
  const value = String(result.value ?? '').trim();
  if (!value) throw new Error(`${promptText} is required`);
  return value;
}

async function initCommand() {
  const cwd = process.cwd();
  const fudgeDir = path.join(cwd, 'fudge');
  const configPath = path.join(cwd, 'fudge.config.ts');
  const templatesDir = path.join(fudgeDir, 'templates');
  const templatesIndexPath = path.join(templatesDir, 'index.ts');

  if (fs.existsSync(configPath)) {
    throw new Error(`'${configPath}' already exists. Refusing to overwrite.`);
  }
  if (fs.existsSync(fudgeDir)) {
    throw new Error(`'${fudgeDir}' already exists. Refusing to overwrite.`);
  }

  fs.mkdirSync(templatesDir, { recursive: true });

  const resendApiKey = await ensureNonEmpty('Resend API key (RESEND_API_KEY)', process.env.RESEND_API_KEY);
  const resendFrom = await ensureNonEmpty('From email address (RESEND_FROM)', process.env.RESEND_FROM ?? 'no-reply@example.com');
  const redisUrl = await ensureNonEmpty('Redis URL (FUDGE_REDIS_URL)', process.env.FUDGE_REDIS_URL ?? 'redis://localhost:6379');
  const postgresUrl = await ensureNonEmpty('Postgres URL (DATABASE_URL)', process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/fudge');

  const templatesFile = `import type { TemplateDefinition } from 'fudge';

export const templates = {
  welcome: {
    id: 'welcome',
    subject: 'Welcome, {{name}}',
    body: \`Hello {{name}},\\n\\nThanks for signing up!\\n\\n— Fudge\`,
  } as TemplateDefinition,
} satisfies Record<string, TemplateDefinition>;
`;

  const configFile = `import { templates } from './fudge/templates/index';

export default {
  plugins: ['resend'],
  templates,
  defaults: {
    channels: ['email'],
    providers: {
      email: 'resend',
    },
  },
  queue: {
    redisUrl: ${JSON.stringify(redisUrl)},
  },
  drizzle: {
    postgresUrl: ${JSON.stringify(postgresUrl)},
  },
  resend: {
    apiKey: ${JSON.stringify(resendApiKey)},
    from: ${JSON.stringify(resendFrom)},
  },
};
`;

  fs.writeFileSync(templatesIndexPath, templatesFile, 'utf8');
  fs.writeFileSync(configPath, configFile, 'utf8');

  // eslint-disable-next-line no-console
  console.log('Fudge project initialized.');
  // eslint-disable-next-line no-console
  console.log(`Created: ${configPath}`);
  // eslint-disable-next-line no-console
  console.log(`Created templates: ${templatesIndexPath}`);
  // eslint-disable-next-line no-console
  console.log('Next: start a worker and call `fudge.notify()` from your app.');
}

async function validateCommand() {
  try {
    const config = await loadFudgeConfig(process.cwd());
    const registry = resolvePluginRegistry(config.plugins);

    const defaultChannels = config.defaults?.channels ?? ['email'];
    for (const channel of defaultChannels) {
      if (!registry.channels[channel as any]) {
        throw new Error(`No registered channel '${channel}'`);
      }
      const hasProvider = Object.values(registry.providers).some((p) => p?.channel === channel);
      if (!hasProvider) {
        throw new Error(`No provider registered for default channel '${channel}'`);
      }
    }

    // Basic template sanity: ensure ids match keys.
    for (const [key, tpl] of Object.entries(config.templates)) {
      if (tpl.id !== key) {
        throw new Error(`Template key '${key}' does not match template.id '${tpl.id}'`);
      }
    }

    // eslint-disable-next-line no-console
    console.log('Config validated successfully.');
  } catch (err) {
    if (err instanceof FudgeConfigError) {
      // eslint-disable-next-line no-console
      console.error(err.message);
      for (const issue of err.issues) {
        // eslint-disable-next-line no-console
        console.error(`- ${issue.path}: ${issue.message}`);
      }
    } else {
      // eslint-disable-next-line no-console
      console.error((err as Error).message);
    }
    process.exit(1);
  }
}

const main = defineCommand({
  meta: {
    name: 'fudge',
    description: 'Fudge CLI',
    version: '0.0.0',
  },
  subCommands: {
    init: defineCommand({
      meta: { name: 'init', description: 'Initialize a new Fudge project' },
      run: async () => {
        await initCommand();
      },
    }),
    validate: defineCommand({
      meta: { name: 'validate', description: 'Validate resolved Fudge config' },
      run: async () => {
        await validateCommand();
      },
    }),
  },
});

runMain(main);

