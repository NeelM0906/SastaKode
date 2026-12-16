// Used only by the --smoke build. Points the desktop engine at a loopback server.
import { main } from '../src/desktop.js';

const base = process.env.SASTAKODE_DEV_GATEWAY;
if (base && new URL(base).hostname !== '127.0.0.1') throw Error('Loopback only.');
main(base || undefined);
