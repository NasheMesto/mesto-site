import { parentPort } from 'node:worker_threads';
import * as tf from '@tensorflow/tfjs';
import * as nsfw from 'nsfwjs';
import sharp from 'sharp';
let model;
parentPort.on('message',async({id,bytes})=>{
 try{
  model ||= await nsfw.load('MobileNetV2');
  const input=sharp(Buffer.from(bytes),{limitInputPixels:20000000,animated:false,failOn:'error'});
  const meta=await input.metadata();if(!['jpeg','png','webp'].includes(meta.format)||meta.pages>1)throw Error('format');
  const jpeg=await input.rotate().resize({width:1024,height:1024,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:84}).toBuffer();
  const raw=await sharp(jpeg).resize(224,224,{fit:'fill'}).removeAlpha().raw().toBuffer();
  const tensor=tf.tensor3d(new Uint8Array(raw),[224,224,3],'int32');
  let predictions;try{predictions=await model.classify(tensor);}finally{tensor.dispose();}
  parentPort.postMessage({id,jpeg,predictions});
 }catch(error){parentPort.postMessage({id,error:error.message==='format'?'format':'image_check'});}
});
