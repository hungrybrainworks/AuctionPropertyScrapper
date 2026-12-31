import assert from 'node:assert/strict';
import test from 'node:test';
import { isNearElectronicCity, parseIndianDate, parseRupees } from './routes.js';

test('parses Indian auction date and time as India Standard Time', () => {
    const parsed = parseIndianDate('31-12-2026 10:30 AM');
    assert.equal(parsed.date, '2026-12-31');
    assert.equal(parsed.dateTime, '2026-12-31T10:30:00+05:30');
    assert.equal(parsed.epoch, Date.parse('2026-12-31T10:30:00+05:30'));
});

test('rejects impossible calendar dates', () => {
    assert.deepEqual(parseIndianDate('31/02/2026'), {
        date: null,
        dateTime: null,
        epoch: null,
    });
});

test('parses Indian comma-grouped rupee amounts', () => {
    assert.equal(parseRupees('₹ 1,23,45,678'), 12_345_678);
});

test('converts lakh and crore reserve prices to rupees', () => {
    assert.equal(parseRupees('₹ 75 Lakh'), 7_500_000);
    assert.equal(parseRupees('1.25 Crore'), 12_500_000);
});

test('classifies Electronic City surrounding localities', () => {
    assert.equal(isNearElectronicCity('Bengaluru', 'Flat at Doddathoguru'), true);
    assert.equal(isNearElectronicCity('Bengaluru', 'Property near Hosa Road'), true);
    assert.equal(isNearElectronicCity('Mysuru', 'Residential plot'), false);
});
