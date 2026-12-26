const assert=require('assert/strict');
const bwipjs=require('bwip-js'),{PNG}=require('pngjs');
const {RGBLuminanceSource,BinaryBitmap,HybridBinarizer,MultiFormatReader,DecodeHintType,BarcodeFormat}=require('@zxing/library');
(async()=>{
  for(const [bcid,text,format] of [['ean13','7791234567898',BarcodeFormat.EAN_13],['ean8','96385074',BarcodeFormat.EAN_8],['upca','012345678905',BarcodeFormat.UPC_A],['code128','CAJA-24-TEST',BarcodeFormat.CODE_128]]){
    const buffer=await bwipjs.toBuffer({bcid,text,scale:3,height:20,includetext:false,padding:20,backgroundcolor:'FFFFFF'});
    const png=PNG.sync.read(buffer),pixels=new Int32Array(png.width*png.height);
    for(let i=0;i<pixels.length;i++)pixels[i]=(png.data[i*4]<<16)|(png.data[i*4+1]<<8)|png.data[i*4+2];
    const reader=new MultiFormatReader();reader.setHints(new Map([[DecodeHintType.POSSIBLE_FORMATS,[format]]]));
    const result=reader.decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels,png.width,png.height))));assert.equal(result.getText(),text);console.log(`OK decodificar ${bcid}: ${text}`);
  }
})().catch(e=>{console.error(e);process.exit(1);});
