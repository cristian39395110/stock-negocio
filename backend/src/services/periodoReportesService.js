const moment=require('moment-timezone');

function fechaValida(valor) {return typeof valor==='string' && moment(valor,'YYYY-MM-DD',true).isValid();}
function resolverPeriodo(tenant,query={},ahora=new Date()) {
  let configuradas={};
  if(process.env.REPORTES_ZONAS_COMERCIO){try{configuradas=JSON.parse(process.env.REPORTES_ZONAS_COMERCIO);}catch{throw new Error('Configuración de zonas horarias inválida.');}}
  const zona=query.zonaHoraria || configuradas[tenant] || process.env.REPORTES_ZONA_HORARIA || 'America/Argentina/Buenos_Aires';
  if(typeof zona!=='string' || !moment.tz.zone(zona))throw new Error('Zona horaria inválida.');
  const periodo=query.periodo || 'hoy', hoy=moment(ahora).tz(zona).startOf('day');
  let inicio=hoy.clone(),fin=hoy.clone();
  switch(periodo){
    case 'hoy':break;
    case 'ayer':inicio.subtract(1,'day');fin.subtract(1,'day');break;
    case 'ultimos7':inicio.subtract(6,'days');break;
    case 'mes':inicio.startOf('month');fin.endOf('month').startOf('day');break;
    case 'mesAnterior':inicio.subtract(1,'month').startOf('month');fin=inicio.clone().endOf('month').startOf('day');break;
    case 'personalizado':
      if(!fechaValida(query.desde)||!fechaValida(query.hasta))throw new Error('Completá desde y hasta con fechas válidas (AAAA-MM-DD).');
      inicio=moment.tz(query.desde,'YYYY-MM-DD',true,zona);fin=moment.tz(query.hasta,'YYYY-MM-DD',true,zona);break;
    default:throw new Error('Período inválido.');
  }
  if(inicio.isAfter(fin))throw new Error('La fecha desde no puede superar la fecha hasta.');
  if(inicio.year()<1900 || fin.year()>9998)throw new Error('Fechas fuera de rango.');
  const hastaExclusivo=fin.clone().add(1,'day').startOf('day');
  return {nombre:periodo,zonaHoraria:zona,desde:inicio.format('YYYY-MM-DD'),hasta:fin.format('YYYY-MM-DD'),inicio:inicio.toDate(),fin:hastaExclusivo.toDate()};
}
const utcSQL=fecha=>moment(fecha).utc().format('YYYY-MM-DD HH:mm:ss.SSS');

// Agrupación local independiente de las tablas de zonas horarias de MySQL.
// Los intervalos de offset contemplan cambios de horario de verano históricos.
function expresionDia(periodo,replacements,columna='v.createdAt') {
  const zona=moment.tz.zone(periodo.zonaHoraria),inicio=+periodo.inicio,fin=+periodo.fin;
  const cambios=zona.untils.filter(t=>Number.isFinite(t)&&t>inicio&&t<fin);
  const puntos=[inicio,...cambios,fin];
  if(puntos.length===2){replacements.offsetDia=-zona.utcOffset(inicio);return `DATE_FORMAT(TIMESTAMPADD(MINUTE, :offsetDia, ${columna}), '%Y-%m-%d')`;}
  const condiciones=[];
  for(let i=0;i<puntos.length-1;i++){
    replacements[`tzInicio${i}`]=utcSQL(puntos[i]);replacements[`tzFin${i}`]=utcSQL(puntos[i+1]);replacements[`tzOffset${i}`]=-zona.utcOffset(puntos[i]);
    condiciones.push(`WHEN ${columna} >= :tzInicio${i} AND ${columna} < :tzFin${i} THEN :tzOffset${i}`);
  }
  return `DATE_FORMAT(TIMESTAMPADD(MINUTE, CASE ${condiciones.join(' ')} ELSE 0 END, ${columna}), '%Y-%m-%d')`;
}
module.exports={resolverPeriodo,expresionDia,utcSQL,fechaValida};
