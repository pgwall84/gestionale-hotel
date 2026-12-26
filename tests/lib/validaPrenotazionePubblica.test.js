const { validaPrenotazionePubblica: valida } = require('../../backend/utils/validaPrenotazionePubblica');

const OGGI = '2026-12-26';
const ok = {
  tipo_camera_id: 3, data_arrivo: '2027-06-01', data_partenza: '2027-06-03', adulti: 2,
  bambini_eta: [4], nome: 'Mario', cognome: 'Rossi', email: 'Mario@Example.it', telefono: '333',
};
const errore = (patch) => valida({ ...ok, ...patch }, OGGI).errore;

describe('validaPrenotazionePubblica', () => {
  test('richiesta valida: normalizza email in minuscolo', () => {
    const r = valida(ok, OGGI);
    expect(r.errore).toBeUndefined();
    expect(r.dati.email).toBe('mario@example.it');
    expect(r.dati.tipoId).toBe(3);
  });
  test('arrivo oggi accettato, ieri rifiutato', () => {
    expect(errore({ data_arrivo: '2026-12-26', data_partenza: '2026-12-27' })).toBeUndefined();
    expect(errore({ data_arrivo: '2026-12-25', data_partenza: '2026-12-27' })).toMatch(/passato/);
  });
  test.each([['2027-6-1'], ['2027-02-31'], ['domani'], [20270601]])('data malformata %p rifiutata', (v) => {
    expect(errore({ data_arrivo: v })).toMatch(/formato/);
  });
  test('partenza non dopo arrivo e soggiorno oltre 30 notti rifiutati', () => {
    expect(errore({ data_partenza: '2027-06-01' })).toMatch(/successiva/);
    expect(errore({ data_partenza: '2027-07-05' })).toMatch(/30 notti/);
  });
  test('adulti e bambini fuori limite rifiutati', () => {
    expect(errore({ adulti: 0 })).toMatch(/adulti/);
    expect(errore({ adulti: 11 })).toMatch(/adulti/);
    expect(errore({ bambini_eta: Array(11).fill(5) })).toMatch(/bambini/);
    expect(errore({ bambini_eta: '5' })).toMatch(/elenco/);
  });
  test('email, nome e telefono: formato e lunghezze', () => {
    expect(errore({ email: 'senza-chiocciola' })).toMatch(/email/);
    expect(errore({ nome: 'a'.repeat(101) })).toMatch(/lunghi/);
    expect(errore({ telefono: '1'.repeat(31) })).toMatch(/telefono/);
    expect(errore({ cognome: '  ' })).toMatch(/obbligatori/);
  });
  test('tipo_camera_id non numerico rifiutato', () => {
    expect(errore({ tipo_camera_id: 'x' })).toMatch(/tipo_camera_id/);
    expect(errore({ tipo_camera_id: -1 })).toMatch(/tipo_camera_id/);
  });
});
