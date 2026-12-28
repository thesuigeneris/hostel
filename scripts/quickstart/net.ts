import { createConnection, createServer } from 'node:net';

/** False only when the port is taken; any other failure (say, no such address on this computer) can't tell. */
function canListen(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', (e: NodeJS.ErrnoException) => resolve(e.code !== 'EADDRINUSE' && e.code !== 'EACCES'));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

function answers(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host });
    const done = (v: boolean) => {
      socket.destroy();
      resolve(v);
    };
    socket.setTimeout(500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/**
 * Free when nothing answers on this computer's own addresses and the port can be taken on all of them. Both checks,
 * because a server bound to 127.0.0.1 only doesn't always stop a listener on every address, and the reverse.
 */
export async function portFree(port: number): Promise<boolean> {
  if ((await answers(port, '127.0.0.1')) || (await answers(port, '::1'))) return false;
  return (await canListen(port, '0.0.0.0')) && (await canListen(port, '127.0.0.1'));
}
