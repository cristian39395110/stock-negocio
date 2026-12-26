const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const secret = process.env.PREVIEW_SECRET || crypto.randomBytes(32).toString('hex');
const usados = new Map();
const digest = data => crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
const emitir = (req, tipo, data) => jwt.sign({ tenant: req.forrajeriaId, usuario: req.usuario.id, tipo, hash: digest(data), jti:crypto.randomUUID() }, secret, { expiresIn: '15m' });
const verificar = (req, tipo, data, consumir = false) => {
  try {
    const token = jwt.verify(req.body.tokenVistaPrevia, secret, { algorithms: ['HS256'] });
    for (const [id,exp] of usados) if(exp < Date.now()) usados.delete(id);
    const valido = !usados.has(token.jti) && token.tenant === req.forrajeriaId && token.usuario === req.usuario.id && token.tipo === tipo && token.hash === digest(data);
    if(valido && consumir) usados.set(token.jti,token.exp*1000);
    return valido;
  } catch { return false; }
};
module.exports = { emitir, verificar };
