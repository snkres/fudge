import type { Channel, Provider, ProviderSendInput } from '../types/index.js';

export const emailChannel: Channel<ProviderSendInput> = {
  id: 'email',
  async send(payload, provider: Provider, providerConfig: unknown) {
    if (provider.channel !== 'email') {
      throw new Error(`Provider ${provider.id} is not compatible with channel email`);
    }
    return provider.send(payload, providerConfig);
  },
};

