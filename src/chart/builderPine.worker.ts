import { builderPineSession } from './builderPineRuntime.ts';

const run = builderPineSession();
self.onmessage = ({ data }: MessageEvent<Parameters<typeof run>[0]>) => {
  self.postMessage(run(data));
};
