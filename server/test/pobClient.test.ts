import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';
import { PobClient } from '../src/engine/pobClient.js';

class FakeChildProcess extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  killed = false;

  kill(): boolean {
    this.killed = true;
    return true;
  }
}

describe('PobClient', () => {
  it('buffers partial stdout chunks, waits for ready, queues sequential calls, and forwards stderr', async () => {
    const procs: FakeChildProcess[] = [];
    const logs: string[] = [];

    const client = new PobClient({
      spawnFn: (() => {
        const proc = new FakeChildProcess();
        procs.push(proc);
        setTimeout(() => {
          proc.stderr.write('loading passive tree\n');
          // Split ready handshake across two chunks
          proc.stdout.write('{"event":"rea');
          setTimeout(() => proc.stdout.write('dy","treeVersion":"0_2"}\n'), 5);
        }, 5);

        proc.stdin.on('data', (buf: Buffer) => {
          const lines = buf.toString('utf8').split('\n').filter(Boolean);
          for (const line of lines) {
            const req = JSON.parse(line) as { id: number; cmd: string };
            setTimeout(() => {
              if (req.cmd === 'ping') {
                proc.stdout.write(
                  JSON.stringify({ id: req.id, ok: true, result: { pong: true, treeVersion: '0_2' } }) + '\n',
                );
              } else if (req.cmd === 'export_xml') {
                proc.stdout.write(
                  JSON.stringify({ id: req.id, ok: false, error: 'boom' }) + '\n',
                );
              }
            }, 5);
          }
        });
        return proc;
      }) as never,
      onLog: (line) => logs.push(line),
    });

    try {
      const [ping1, exportRes] = await Promise.allSettled([client.ping(), client.exportXml()]);
      assert.equal(ping1.status, 'fulfilled');
      assert.deepEqual(ping1.value, { pong: true, treeVersion: '0_2' });
      assert.equal(exportRes.status, 'rejected');
      assert.match(String(exportRes.reason), /boom/);
      assert.equal(client.isReady(), true);
      assert.equal(client.getTreeVersion(), '0_2');
      assert.deepEqual(logs, ['loading passive tree']);
    } finally {
      client.close();
    }
  });

  it('automatically respawns after a process crash or timeout', async () => {
    let spawnCount = 0;
    const client = new PobClient({
      defaultTimeoutMs: 50,
      spawnFn: (() => {
        spawnCount++;
        const currentSpawn = spawnCount;
        const proc = new FakeChildProcess();
        setTimeout(() => {
          proc.stdout.write('{"event":"ready","treeVersion":"0_2"}\n');
        }, 5);

        proc.stdin.on('data', (buf: Buffer) => {
          const req = JSON.parse(buf.toString('utf8').trim()) as { id: number; cmd: string };
          if (currentSpawn === 1) {
            // Crash on first request
            setTimeout(() => proc.emit('exit', 137, null), 5);
            return;
          }
          if (currentSpawn === 2) {
            // Hang on second request to trigger timeout
            return;
          }
          setTimeout(() => {
            proc.stdout.write(
              JSON.stringify({ id: req.id, ok: true, result: { pong: true, treeVersion: '0_2' } }) + '\n',
            );
          }, 5);
        });
        return proc;
      }) as never,
      onLog: () => undefined,
    });

    try {
      await assert.rejects(() => client.ping(), /exited unexpectedly/);
      await assert.rejects(() => client.ping(), /timed out/);
      const ok = await client.ping();
      assert.deepEqual(ok, { pong: true, treeVersion: '0_2' });
      assert.equal(spawnCount, 3);
    } finally {
      client.close();
    }
  });
});
