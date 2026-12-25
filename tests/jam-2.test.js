import test from 'node:test';
import { carelessJam } from './careless-jam.js';

test('five minutes of careless jamming, second time', { timeout: 120000 }, () => carelessJam(2024));
