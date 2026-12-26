// backend/utils/validaPrenotazionePubblica.js — validazione di forma dei
// dati che arrivano da POST /api/booking-pubblico/prenota (endpoint senza
// login). Funzione pura: nessun accesso a DB o rete, testabile da sola.
// Audit sicurezza del 26/12/2026: prima di oggi date passate, formati
// strani, email senza formato e liste di bambini di lunghezza arbitraria
// arrivavano fino al motore prezzi e al database.

const MAX_NOTTI = 30;
const MAX_ADULTI = 10;
const MAX_BAMBINI = 10;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function dataValida(testo) {
  if (typeof testo !== 'string' || !RE_DATA.test(testo)) return false;
  const d = new Date(`${testo}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === testo;
}

function notti(arrivo, partenza) {
  return Math.round((Date.parse(`${partenza}T00:00:00Z`) - Date.parse(`${arrivo}T00:00:00Z`)) / 86400000);
}

// oggiIso: data di oggi (YYYY-MM-DD, fuso Europe/Rome) passata dal chiamante
// così la funzione resta deterministica nei test.
// Ritorna { errore } oppure { dati } con i campi normalizzati.
function validaPrenotazionePubblica(body, oggiIso) {
  const b = body || {};

  const tipoId = Number(b.tipo_camera_id);
  if (!Number.isInteger(tipoId) || tipoId <= 0) return { errore: 'tipo_camera_id non valido.' };

  if (!dataValida(b.data_arrivo) || !dataValida(b.data_partenza)) {
    return { errore: 'Le date devono essere nel formato AAAA-MM-GG.' };
  }
  if (b.data_arrivo < oggiIso) return { errore: 'La data di arrivo non può essere nel passato.' };
  if (b.data_partenza <= b.data_arrivo) return { errore: 'data_partenza deve essere successiva a data_arrivo.' };
  if (notti(b.data_arrivo, b.data_partenza) > MAX_NOTTI) {
    return { errore: `Il soggiorno non può superare ${MAX_NOTTI} notti. Per periodi più lunghi contatta l'hotel.` };
  }

  const adulti = b.adulti === undefined || b.adulti === null || b.adulti === '' ? 1 : Number(b.adulti);
  if (!Number.isInteger(adulti) || adulti < 1 || adulti > MAX_ADULTI) {
    return { errore: `Il numero di adulti deve essere tra 1 e ${MAX_ADULTI}.` };
  }
  if (b.bambini_eta !== undefined && b.bambini_eta !== null && !Array.isArray(b.bambini_eta)) {
    return { errore: 'bambini_eta deve essere un elenco di età.' };
  }
  if (Array.isArray(b.bambini_eta) && b.bambini_eta.length > MAX_BAMBINI) {
    return { errore: `Al massimo ${MAX_BAMBINI} bambini per prenotazione.` };
  }

  const testo = (v, max) => (typeof v === 'string' ? v.trim() : '').slice(0, max + 1);
  const nome = testo(b.nome, 100);
  const cognome = testo(b.cognome, 100);
  const email = testo(b.email, 254).toLowerCase();
  const telefono = testo(b.telefono, 30);
  if (!nome || !cognome || !email) return { errore: 'nome, cognome ed email sono obbligatori.' };
  if (nome.length > 100 || cognome.length > 100) return { errore: 'Nome o cognome troppo lunghi.' };
  if (email.length > 254 || !RE_EMAIL.test(email)) return { errore: 'Indirizzo email non valido.' };
  if (telefono.length > 30) return { errore: 'Numero di telefono troppo lungo.' };

  return { dati: { tipoId, adulti, nome, cognome, email, telefono: telefono || null } };
}

module.exports = { validaPrenotazionePubblica, MAX_NOTTI, MAX_ADULTI, MAX_BAMBINI };
