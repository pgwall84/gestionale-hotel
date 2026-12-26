'use client';

// Copertura tariffe (13/12/2026) — mostra, per ogni tipo camera e
// trattamento, le notti dei prossimi 12 mesi in cui il sito NON ha un
// prezzo (e quindi non può vendere). Dati da GET /tariffe/copertura, che
// usa lo stesso motore del sito pubblico. "Chiuso" = stop-sell messo a
// mano: una scelta, non un buco, mostrato a parte.

import { useState, useEffect, useCallback } from 'react';
import api from '@/lib/api';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const ETICHETTE = { bb: 'B&B', mezza_pensione: 'Mezza pensione', pensione_completa: 'Pensione completa' };

function fmtData(iso) {
  const [a, m, g] = iso.split('-').map(Number);
  return `${g} ${MESI[m - 1]} ${String(a).slice(2)}`;
}
function fmtIntervallo({ dal, al }) {
  return dal === al ? fmtData(dal) : `${fmtData(dal)} – ${fmtData(al)}`;
}

// `versione` cambia quando il listino viene modificato: serve un ricalcolo
// vero (la prima volta si accetta la cache lato server).
export default function SezioneCopertura({ versione, onErrore }) {
  const [dati, setDati] = useState(null);
  const [calcolo, setCalcolo] = useState(true);

  const carica = useCallback(async (ricalcola) => {
    setCalcolo(true);
    try {
      const res = await api.get(ricalcola ? '/tariffe/copertura?ricalcola=1' : '/tariffe/copertura');
      setDati(res.data);
    } catch (err) {
      onErrore?.(err.message || 'Errore nel controllo della copertura tariffe.');
    } finally {
      setCalcolo(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    carica(versione > 1);
  }, [versione, carica]);

  const trattamenti = dati?.trattamenti_controllati || [];
  const tuttoOk = dati && dati.totale_buchi === 0 && !dati.tipi.some(t => t.errore);

  return (
    <div className="rounded-xl p-4" style={{ background: 'var(--card)', border: '0.5px solid var(--border)' }}>
      <div className="flex items-start justify-between gap-3 mb-1">
        <h3 className="text-sm font-semibold" style={{ color: 'var(--foreground)' }}>Copertura tariffe</h3>
        <button onClick={() => carica(true)} disabled={calcolo}
                className="text-xs font-medium px-3 py-1.5 rounded-lg disabled:opacity-60"
                style={{ border: '0.5px solid var(--border)', color: 'var(--foreground)' }}>
          {calcolo ? 'Calcolo in corso...' : 'Ricalcola'}
        </button>
      </div>
      <p className="text-xs mb-3" style={{ color: 'var(--muted-foreground)' }}>
        Notti dei prossimi 12 mesi in cui il sito non ha un prezzo e quindi non può vendere. Si calcola con 2 adulti (1 per i tipi da un posto). Mezza e pensione completa si controllano solo se hanno un supplemento impostato. Non verifica che il prezzo sia giusto, solo che esista.
      </p>

      {!dati && calcolo && (
        <p className="text-xs py-2" style={{ color: 'var(--muted-foreground)' }}>Calcolo in corso, può richiedere qualche secondo...</p>
      )}

      {dati && (
        <>
          <p className="text-xs mb-2 font-medium"
             style={{ color: tuttoOk ? 'var(--status-green-text)' : 'var(--status-amber-text)' }}>
            {tuttoOk
              ? '✓ Nessun buco: tutte le notti dal ' + fmtData(dati.dal) + ' al ' + fmtData(dati.fino_a) + ' hanno un prezzo.'
              : `${dati.totale_buchi} ${dati.totale_buchi === 1 ? 'combinazione ha' : 'combinazioni hanno'} notti senza prezzo (dal ${fmtData(dati.dal)} al ${fmtData(dati.fino_a)}).`}
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-xs" style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ color: 'var(--muted-foreground)' }}>
                  <th className="text-left font-medium py-1.5 pr-3">Tipo camera</th>
                  {trattamenti.map(t => (
                    <th key={t} className="text-left font-medium py-1.5 pr-3">{ETICHETTE[t] || t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dati.tipi.map(tipo => (
                  <tr key={tipo.tipo_camera_id} style={{ borderTop: '0.5px solid var(--border)' }}>
                    <td className="py-2 pr-3 align-top font-medium" style={{ color: 'var(--foreground)' }}>{tipo.nome}</td>
                    {tipo.errore ? (
                      <td colSpan={trattamenti.length} className="py-2 pr-3 align-top" style={{ color: 'var(--status-red-text)' }}>
                        Calcolo non riuscito: {tipo.errore}
                      </td>
                    ) : trattamenti.map(t => {
                      const v = tipo.trattamenti[t];
                      return (
                        <td key={t} className="py-2 pr-3 align-top">
                          {v.senza_prezzo.length === 0 ? (
                            <span style={{ color: 'var(--status-green-text)' }}>OK</span>
                          ) : (
                            <div className="flex flex-col gap-0.5" style={{ color: 'var(--status-amber-text)' }}>
                              {v.senza_prezzo.slice(0, 4).map(i => <span key={i.dal}>{fmtIntervallo(i)}</span>)}
                              {v.senza_prezzo.length > 4 && <span>+ altri {v.senza_prezzo.length - 4} periodi</span>}
                            </div>
                          )}
                          {v.chiuso.length > 0 && (
                            <div className="mt-0.5" style={{ color: 'var(--muted-foreground)' }}>
                              chiuso: {fmtIntervallo(v.chiuso[0])}{v.chiuso.length > 1 ? ` e altri ${v.chiuso.length - 1}` : ''}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px]" style={{ color: 'var(--muted-foreground)' }}>
            Calcolato il {new Date(dati.calcolato_il).toLocaleString('it-IT')}. Per correggere un buco: imposta il prezzo camera nella colonna del periodo, o crea un periodo che copra quelle date; per il supplemento, vedi "Supplemento trattamento".
          </p>
        </>
      )}
    </div>
  );
}
