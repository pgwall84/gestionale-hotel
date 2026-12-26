// GET /api/tariffe/copertura[?ricalcola=1] — vedi lib/coperturaTariffe.js.
const { ottieniCopertura } = require('../lib/coperturaTariffe');

async function copertura(req, res) {
  try {
    const dati = await ottieniCopertura({ forza: req.query.ricalcola === '1' });
    res.json(dati);
  } catch (err) {
    console.error('copertura tariffe error:', err);
    res.status(500).json({ error: 'Errore interno' });
  }
}

module.exports = { copertura };
