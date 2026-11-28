// Lets `node --test` load .tsx components: Node strips TypeScript types natively but does not compile JSX.
import { register } from 'node:module';

register('./tsx-hooks.mjs', import.meta.url);
