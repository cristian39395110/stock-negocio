const router=require('express').Router(),controller=require('../controllers/escanerController');
// El QR otorga únicamente permiso temporal para enviar códigos, nunca para cobrar o consultar datos.
router.post('/vincular',controller.vincular);router.post('/lectura',controller.enviar);
router.use(require('../middlewares/autenticar'),require('../middlewares/tenantMiddleware'),require('../middlewares/suscripcionMiddleware'));
router.post('/sesiones',controller.crear);router.get('/sesiones/:id',controller.leer);router.delete('/sesiones/:id',controller.cerrar);
module.exports=router;
