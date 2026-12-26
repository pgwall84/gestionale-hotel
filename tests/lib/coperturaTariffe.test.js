// Test — controllo copertura tariffe (lib/coperturaTariffe.js + utils/raggruppaDate.js).
// Nessun database: pool e motore tariffe sono simulati, si verifica solo la
// logica di raggruppamento, separazione "senza prezzo"/"chiuso" e avviso.

jest.mock('../../backend/config/db', () => ({ query: jest.fn() }));
jest.mock('../../backend/controllers/planningTariffeController', () => ({
  calcolaTariffaPerTrattamentiConPlanning: jest.fn(),
}));

const pool = require('../../backend/config/db');
const { calcolaTariffaPerTrattamentiConPlanning: motore } = require('../../backend/controllers/planningTariffeController');
const { raggruppaDate } = require('../../backend/utils/raggruppaDate');
const { calcolaCopertura, alertDaDati, formattaIntervallo } = require('../../backend/lib/coperturaTariffe');

describe('raggruppaDate', () => {
  test('unisce le date contigue, anche a cavallo di mese e anno', () => {
    expect(raggruppaDate(['2026-12-30', '2026-12-29', '2027-01-01', '2026-12-31'])).toEqual([
      { dal: '2026-12-29', al: '2027-01-01' },
    ]);
  });
  test('separa i buchi e ignora i duplicati', () => {
    expect(raggruppaDate(['2027-03-01', '2027-03-01', '2027-03-03'])).toEqual([
      { dal: '2027-03-01', al: '2027-03-01' },
      { dal: '2027-03-03', al: '2027-03-03' },
    ]);
  });
  test('lista vuota o assente', () => {
    expect(raggruppaDate([])).toEqual([]);
    expect(raggruppaDate(undefined)).toEqual([]);
  });
  test('febbraio di un anno non bisestile', () => {
    expect(raggruppaDate(['2027-02-28', '2027-03-01'])).toEqual([{ dal: '2027-02-28', al: '2027-03-01' }]);
  });
});

describe('calcolaCopertura', () => {
  beforeEach(() => {
    pool.query.mockReset();
    motore.mockReset();
  });

  function simulaDb({ supplementi, tipi, chiusi }) {
    pool.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM tipi_camera')) return { rows: tipi };
      if (sql.includes('FROM supplementi_trattamento')) return { rows: supplementi };
      if (sql.includes('FROM planning_tariffe_giorni')) return { rows: chiusi };
      throw new Error('query inattesa: ' + sql);
    });
  }

  test('controlla la mezza pensione solo se esiste un supplemento, e separa senza prezzo da chiuso', async () => {
    simulaDb({
      supplementi: [{ trattamento: 'mezza_pensione' }],
      tipi: [{ id: 3, nome: 'Matrimoniale', capienza_max: 2 }, { id: 1, nome: 'Singola', capienza_max: 1 }],
      chiusi: [{ tipo_camera_id: 3, trattamento: 'mezza_pensione', data: '2027-02-10' }],
    });
    motore.mockImplementation(async (id, dal, fino, trattamenti, opz) => {
      expect(trattamenti).toEqual(['bb', 'mezza_pensione']);        // niente pensione completa
      expect(opz.adulti).toBe(id === 1 ? 1 : 2);
      return {
        bb: { notti_scoperte: [] },
        mezza_pensione: { notti_scoperte: id === 3 ? ['2027-01-04', '2027-01-05', '2027-02-10'] : ['2027-01-04'] },
      };
    });
    const r = await calcolaCopertura();
    const matr = r.tipi.find(t => t.nome === 'Matrimoniale');
    expect(matr.trattamenti.bb.senza_prezzo).toEqual([]);
    expect(matr.trattamenti.mezza_pensione.senza_prezzo).toEqual([{ dal: '2027-01-04', al: '2027-01-05' }]);
    expect(matr.trattamenti.mezza_pensione.chiuso).toEqual([{ dal: '2027-02-10', al: '2027-02-10' }]);
    expect(r.totale_buchi).toBe(2);   // Matrimoniale e Singola, solo mezza pensione
  });

  test('uno stop-sell sul B&B chiude tutti i trattamenti di quel tipo, senza contarli come buchi', async () => {
    simulaDb({
      supplementi: [{ trattamento: 'mezza_pensione' }],
      tipi: [{ id: 79, nome: 'Doppia uso singola', capienza_max: 1 }],
      chiusi: [{ tipo_camera_id: 79, trattamento: 'bb', data: '2027-01-04' }],
    });
    motore.mockResolvedValue({
      bb: { notti_scoperte: [] },
      mezza_pensione: { notti_scoperte: ['2027-01-04'] },
    });
    const r = await calcolaCopertura();
    expect(r.tipi[0].trattamenti.mezza_pensione.senza_prezzo).toEqual([]);
    expect(r.tipi[0].trattamenti.mezza_pensione.chiuso).toEqual([{ dal: '2027-01-04', al: '2027-01-04' }]);
    expect(r.totale_buchi).toBe(0);
  });

  test('un errore del motore su un tipo non fa fallire gli altri', async () => {
    simulaDb({
      supplementi: [],
      tipi: [{ id: 4, nome: 'Tripla', capienza_max: 3 }, { id: 3, nome: 'Matrimoniale', capienza_max: 2 }],
      chiusi: [],
    });
    motore.mockImplementation(async (id) => {
      if (id === 4) throw new Error('catena di derivazione non supportata');
      return { bb: { notti_scoperte: [] } };
    });
    const r = await calcolaCopertura();
    expect(r.tipi.find(t => t.nome === 'Tripla').errore).toMatch(/catena/);
    expect(r.tipi.find(t => t.nome === 'Matrimoniale').trattamenti.bb.senza_prezzo).toEqual([]);
  });
});

describe('alertDaDati', () => {
  test('nessun avviso senza buchi o senza dati', () => {
    expect(alertDaDati(null)).toBeNull();
    expect(alertDaDati({ totale_buchi: 0, tipi: [] })).toBeNull();
  });
  test('avviso ambra con esempio e link a /tariffe', () => {
    const a = alertDaDati({
      totale_buchi: 2,
      tipi: [{ nome: 'Matrimoniale', trattamenti: { mezza_pensione: { senza_prezzo: [{ dal: '2026-12-29', al: '2027-01-01' }], chiuso: [] } } }],
    });
    expect(a.type).toBe('amber');
    expect(a.link).toBe('/tariffe');
    expect(a.category).toBe('Tariffe');
    expect(a.text).toContain('2 combinazioni');
    expect(a.text).toContain('Matrimoniale, mezza pensione: 29 dic – 1 gen');
  });
  test('formattaIntervallo con un giorno solo', () => {
    expect(formattaIntervallo({ dal: '2027-03-01', al: '2027-03-01' })).toBe('1 mar');
  });
});
