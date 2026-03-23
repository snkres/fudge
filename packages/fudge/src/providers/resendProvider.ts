import { Resend } from 'resend';

import type { Plugin, Provider, ProviderSendInput } from '../types/index.js';
import { emailChannel } from '../channels/email.js';

export interface ResendProviderConfig {
  apiKey: string;
  from: string;
}

export const resendProvider: Provider = {
  id: 'resend',
  channel: 'email',
  configKey: 'resend',
  async send(input: ProviderSendInput, providerConfig: unknown) {
    const cfg = providerConfig as ResendProviderConfig;
    const resend = new Resend(cfg.apiKey);

    // MVP: treat `body` as HTML.
    const result = await resend.emails.send({
      from: cfg.from,
      to: input.to,
      subject: input.subject ?? '(no subject)',
      html: input.body,
    });

    return {
      providerMessageId: (result as any)?.id,
    };
  },
};

export const resendPlugin: Plugin = {
  id: 'resend',
  channels: [emailChannel],
  providers: [resendProvider],
};

