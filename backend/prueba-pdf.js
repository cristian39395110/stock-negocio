const fs = require('fs');
const documentos = require('./src/services/remitoDocumentoService');

(async () => {
  const ruta = process.argv[2];
  const buffer = fs.readFileSync(ruta);

  console.log('PDF cargado:', buffer.length, 'bytes');

  const imagenes = await documentos.convertirPDFaImagenes({
    mimetype: 'application/pdf',
    buffer
  });

  console.log('Conversión correcta:', imagenes.length, 'páginas');

  imagenes.forEach((imagen, i) => {
    console.log(`Página ${i + 1}: ${imagen.buffer.length} bytes`);
  });
})().catch(error => {
  console.error('ERROR:', error);
  process.exitCode = 1;
});
