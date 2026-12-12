import { createApp } from './app';
import { env } from './config/env';

const app = createApp();

app.listen(env.port, () => {
  console.log(
    `[MSTC WOC 9.0] Server listening on ${env.appOrigin} (port ${env.port}, env=${env.nodeEnv})`
  );
});
