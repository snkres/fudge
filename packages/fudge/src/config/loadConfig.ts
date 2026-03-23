import fs from 'node:fs';
import path from 'node:path';
import { createJiti } from 'jiti';

import type { FudgeConfig } from '../types/index.js';
import { validateFudgeConfig } from './validateConfig.js';

const CONFIG_FILENAMES = ['fudge.config.ts', 'fudge.config.mjs', 'fudge.config.js'] as const;

function findConfigFile(startDir: string): { configPath: string; filename: string } {
  let dir = path.resolve(startDir);

  while (true) {
    for (const filename of CONFIG_FILENAMES) {
      const candidate = path.join(dir, filename);
      if (fs.existsSync(candidate)) return { configPath: candidate, filename };
    }

    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(
        `Could not find a ${CONFIG_FILENAMES.join(' / ')} config while walking up from: ${startDir}`,
      );
    }
    dir = parent;
  }
}

export async function loadFudgeConfig(cwd: string = process.cwd()): Promise<FudgeConfig> {
  const { configPath } = findConfigFile(cwd);

  const jiti = createJiti(cwd);

  const mod = await jiti(configPath);
  const raw = (mod && 'default' in mod ? (mod as any).default : mod) as unknown;

  return validateFudgeConfig(raw);
}

