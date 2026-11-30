import test from 'node:test';
import assert from 'node:assert/strict';
import {
    validCoordinates,
    distanceKm,
    rankShelters,
    nearestAvailable
} from '../src/mapUtils.js';

const pos = { lat: 7.2, lng: 79.87 };

const rows = [
    { shelterId: 1, latitude: 7.201, longitude: 79.87, status: 'Full', spaces: 0 },
    { shelterId: 2, latitude: 7.22, longitude: 79.87, status: 'Open', spaces: 10 },
    { shelterId: 3, latitude: 7.5, longitude: 79.87, status: 'Open', spaces: 20 },
    { shelterId: 4, latitude: null, longitude: 79.87, status: 'Open', spaces: 10 }
];

test('Validate coordinates', () => {
    for (const p of [[null, 79], [undefined, 79], [' ', 79], [91, 79], [7, 181], [0, 0], [false, 79]]) {
        assert.equal(validCoordinates(...p), false);
    }
    assert.equal(validCoordinates('7.2', '79.87'), true);
});

test('Calculate shelter distance', () => {
    assert.equal(distanceKm(7, 80, 7, 80), 0);
    assert.ok(Math.abs(distanceKm(0, 0, 1, 0) - 111.2) < 0.2);
    assert.ok(Number.isFinite(distanceKm(0, 0, 0, 180)));
});

test('Find nearest available shelter', () => {
    const ranked = rankShelters([...rows].reverse(), pos);
    assert.deepEqual(ranked.map(s => s.shelterId), [1, 2, 3]);
    assert.equal(nearestAvailable(ranked, pos).shelterId, 2);
});

test('Handle unavailable shelters and missing location', () => {
    assert.equal(nearestAvailable(rankShelters(rows, null), null), null);
    assert.equal(nearestAvailable(rankShelters([rows[0]], pos), pos), null);
});
