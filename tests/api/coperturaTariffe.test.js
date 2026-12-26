// Test — GET /api/tariffe/copertura (controllo copertura tariffe, 13/12/2026).
// Permessi e forma della risposta; la logica di raggruppamento è già coperta
// in tests/lib/coperturaTariffe.test.js senza database.

const request = require('supertest');
const app = require('../../backend/app');
const { authHeader } = require('../helpers/auth');
const { chiudiPool } = require('../helpers/db');

afterAll(async () => { await chiudiPool(); });

describe('GET /api/tariffe/copertura', () => {
  test('senza token → 401', async () => {
    const res = await request(app).get('/api/tariffe/copertura');
    expect(res.status).toBe(401);
  });

  test('cameriere → 403', async () => {
    const res = await request(app).get('/api/tariffe/copertura').set(authHeader.cameriere());
    expect(res.status).toBe(403);
  });

  test('receptionist (sola lettura) → 200 con la struttura attesa', async () => {
    const res = await request(app).get('/api/tariffe/copertura').set(authHeader.receptionist());
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.tipi)).toBe(true);
    expect(res.body.trattamenti_controllati).toContain('bb');
    expect(typeof res.body.totale_buchi).toBe('number');
    for (const tipo of res.body.tipi) {
      expect(tipo).toHaveProperty('tipo_camera_id');
      expect(tipo).toHaveProperty('nome');
    }
  }, 60000);
});
