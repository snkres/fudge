## Fudge

Fudge is a typed notification framework built around:
- a plugin + hook architecture,
- channel/provider abstractions (email, sms, push, in-app),
- a storage adapter layer,
- and optional queued delivery via BullMQ.

This repository currently includes a working end-to-end vertical slice for **email notifications** (Resend + Drizzle/Postgres + BullMQ).

If you want the quickest path, start with the docs: `packages/fudge-docs`.

## Quick start

From your app’s working directory (where you want `fudge.config.ts` to live):

```sh
fudge init
```

Then start the worker (Node only):

```sh
node worker.ts
```

Finally, call `fudge.notify()` from your app:

```ts
import { notify } from 'fudge';

await notify({
  to: 'you@example.com',
  template: {
    id: 'welcome',
    variables: { name: 'Mahmoud' },
  },
});
```

## 1. Setup your project

From the directory where your `fudge.config.ts` should live:

```sh
fudge init
```

This creates:
- `fudge.config.ts`
- `fudge/templates/index.ts`

Your config must include (at minimum):
- `plugins: ['resend']`
- `drizzle.postgresUrl`
- `queue.redisUrl`
- `resend.apiKey` and `resend.from`

## 2. Start the worker (Node only)

Example `worker.ts`:

```ts
import { startMvpWorker } from 'fudge';

startMvpWorker({ concurrency: 5 }).catch((err) => {
  console.error(err);
  process.exit(1);
});
```

Run it with Node:

```sh
node worker.ts
```

## 3. Call `fudge.notify()`

Example `app.ts`:

```ts
import { notify } from 'fudge';

await notify({
  to: 'you@example.com',
  template: {
    id: 'welcome',
    variables: { name: 'Mahmoud' },
  },
});
```

## Notes / MVP limitations

- This MVP assumes `to` is both `userId` and the email address for the `email` channel.
- The Drizzle schema is included in the core adapter, but migrations/DDL are not generated automatically yet (Phase 6).
