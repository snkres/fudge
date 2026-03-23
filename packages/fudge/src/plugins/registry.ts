import type { Channel, ChannelId, Hook, HookName, Plugin, Provider, ProviderId } from '../types/index.js';

import { resendPlugin } from '../providers/resendProvider.js';

const builtinPlugins: Record<string, Plugin> = {
  [resendPlugin.id]: resendPlugin,
};

export interface ResolvedPluginRegistry {
  hooks: Partial<Record<HookName, Hook[]>>;
  channels: Partial<Record<ChannelId, Channel<any>>>;
  providers: Partial<Record<ProviderId, Provider>>;
}

export function resolvePluginRegistry(pluginIds: string[]): ResolvedPluginRegistry {
  const hooks: ResolvedPluginRegistry['hooks'] = {};
  const channels: ResolvedPluginRegistry['channels'] = {};
  const providers: ResolvedPluginRegistry['providers'] = {};

  for (const pluginId of pluginIds) {
    const plugin = builtinPlugins[pluginId];
    if (!plugin) {
      throw new Error(`Unknown plugin id '${pluginId}'. Known plugins: ${Object.keys(builtinPlugins).join(', ')}`);
    }

    if (plugin.channels) {
      for (const channel of plugin.channels) {
        if (channels[channel.id]) {
          throw new Error(`Plugin conflict: channel '${channel.id}' is registered multiple times`);
        }
        channels[channel.id] = channel;
      }
    }

    if (plugin.providers) {
      for (const provider of plugin.providers) {
        if (providers[provider.id]) {
          throw new Error(`Plugin conflict: provider '${provider.id}' is registered multiple times`);
        }
        providers[provider.id] = provider;
      }
    }

    if (plugin.hooks) {
      for (const [hookName, hook] of Object.entries(plugin.hooks)) {
        if (!hook) continue;
        const hn = hookName as HookName;
        hooks[hn] ??= [];
        hooks[hn]!.push(hook);
      }
    }
  }

  return { hooks, channels, providers };
}

