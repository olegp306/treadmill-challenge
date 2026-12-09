import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./RemoteLeaderboardLandingPage.tsx', import.meta.url), 'utf8');

test('publishes the verified November 2026 winners', () => {
  assert.match(source, /\{ value: 'november-2026', label: 'Ноябрь 2026' \}/);
  assert.match(source, /useState<HistoryMonth>\('november-2026'\)/);
  assert.match(source, /name: 'Кашицын Семён', result: '16:53\.48'/);
  assert.match(source, /name: 'Кашицын Семён', result: '02:49\.00'/);
  assert.match(source, /name: 'Кашицын Семён', result: '1647 м'/);
  assert.match(source, /name: 'Кульбакова Анастасия', result: '21:21\.44'/);
  assert.match(source, /name: 'Бортникова Ксюша', result: '03:50\.22'/);
  assert.match(source, /name: 'Бортникова Ксюша', result: '1195 м'/);
});
