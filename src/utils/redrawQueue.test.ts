import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick, setTimeout as sleep } from 'node:timers/promises';
import { coalesceRedraw, pendingRedraws } from './redrawQueue';

test('20 cambios a la vez hacen 2 redibujos y el último ve el estado final', async () => {
  let state = 0;
  let running = 0;
  const drawn: number[] = [];
  // El primero no termina hasta que se han pedido todos, vaya lo rápido que vaya la máquina.
  let release = () => {};
  const requested = new Promise<void>((r) => (release = r));
  const draw = async () => {
    assert.equal(++running, 1, 'nunca dos a la vez');
    const seen = state;
    await requested;
    drawn.push(seen);
    running--;
  };
  const all: Promise<void>[] = [];
  for (let i = 0; i < 20; i++) {
    state++;
    all.push(coalesceRedraw('a', draw));
    if (i === 0) await tick(); // El primero ya está dibujando cuando llegan los demás.
  }
  release();
  await Promise.all(all);
  assert.deepEqual(drawn, [1, 20]);
  await tick();
  assert.equal(pendingRedraws(), 0, 'no deja nada en memoria');
});

test('un cambio que llega durante el segundo redibujo no se pierde', async () => {
  let state = 1;
  const drawn: number[] = [];
  const draw = async () => {
    const seen = state;
    await sleep(10);
    drawn.push(seen);
  };
  const first = coalesceRedraw('b', draw);
  const second = coalesceRedraw('b', draw);
  await first;
  await sleep(3);
  state = 2;
  await Promise.all([second, coalesceRedraw('b', draw)]);
  assert.equal(drawn.at(-1), 2);
});

test('un fallo llega a quien lo pidió y no bloquea los siguientes', async () => {
  const bad = coalesceRedraw('c', async () => {
    throw new Error('Discord caído');
  });
  let ok = false;
  const good = coalesceRedraw('c', async () => {
    ok = true;
  });
  await assert.rejects(bad, /Discord caído/);
  await good;
  assert.ok(ok);
  await tick();
  assert.equal(pendingRedraws(), 0);
});

test('mensajes distintos no se esperan entre sí', async () => {
  const order: string[] = [];
  await Promise.all([
    coalesceRedraw('lento', async () => {
      await sleep(30);
      order.push('lento');
    }),
    coalesceRedraw('rapido', async () => {
      order.push('rapido');
    }),
  ]);
  assert.deepEqual(order, ['rapido', 'lento']);
});
