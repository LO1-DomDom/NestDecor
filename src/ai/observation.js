// Keep the original analysis-job fields alongside the shopping needs.
import { z } from 'zod';
const categories = ['bed','mattress','wardrobe','desk','chair','shelf','lamp','rug','curtain','storage','mirror','table'];
const styles = ['minimalism','scandinavian','vintage'];
const light = ['dim','normal','bright'];
const verdicts = ['OK','NOT_A_ROOM','TOO_DARK','TOO_BLURRY'];
const score = z.number().min(0).max(1);
const observation = z.object({
  style:z.enum(styles), lightLevel:z.enum(light),
  palette:z.array(z.string().regex(/^#[a-fA-F0-9]{6}$/)).min(1).max(6),
  detectedObjects:z.array(z.object({
    label:z.string().min(1).max(100), category:z.enum(categories), confidence:score
  })).max(40),
  quality:z.object({brightness:score, sharpness:score})
});
const obj = properties => ({type:'object',properties,required:Object.keys(properties)});
const choice = values => ({type:'string',enum:values});
const number = {type:'number',minimum:0,maximum:1};
export const observationJson = {
  verdict:choice(verdicts),
  observation:obj({
    style:choice(styles), lightLevel:choice(light),
    palette:{type:'array',items:{type:'string'}},
    detectedObjects:{type:'array',items:obj({
      label:{type:'string'},category:choice(categories),confidence:number
    })},
    quality:obj({brightness:number,sharpness:number})
  })
};
export function readObservation(raw) {
  const verdict = z.enum(verdicts).parse(raw.verdict);
  if (verdict !== 'OK') throw Object.assign(new Error(verdict),{rejection:verdict});
  const v = observation.parse(raw.observation);
  v.detectedObjects = v.detectedObjects.map((o,i)=>({...o,id:'o'+(i+1)}));
  return v;
}
