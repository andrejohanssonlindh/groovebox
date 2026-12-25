import test from 'node:test';
import { carelessJam } from './careless-jam.js';

test('five minutes of careless jamming, first time', { timeout: 120000 }, () => carelessJam(99));
