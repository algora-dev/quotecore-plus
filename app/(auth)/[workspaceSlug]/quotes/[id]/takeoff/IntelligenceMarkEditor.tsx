'use client';

type Point = {x:number;y:number};
type Props = {label:string;points:Point[];width:number;height:number;save:(points:Point[])=>void};

export function IntelligenceMarkEditor({label,points,width,height,save}:Props) {
  return <details className="mt-1">
    <summary className="text-xs">Edit {points.length===1?'position':'endpoints'}</summary>
    <form className="mt-2 grid gap-2" onSubmit={event=>{
      event.preventDefault();
      const form=event.currentTarget, values=new FormData(form);
      const edited=points.map((_,index)=>({x:Number(values.get(`x${index}`)),y:Number(values.get(`y${index}`))}));
      if(edited.length===2&&Math.hypot(edited[1].x-edited[0].x,edited[1].y-edited[0].y)<0.1){
        const field=form.elements.namedItem('x1') as HTMLInputElement;
        field.setCustomValidity('Choose two different points.');
        field.reportValidity();
        return;
      }
      save(edited);
    }} onInput={event=>{(event.currentTarget.elements.namedItem('x1') as HTMLInputElement|null)?.setCustomValidity('');}}>
      {points.map((point,index)=><fieldset key={index} className="grid grid-cols-2 gap-2">
        <legend>{label} · point {index+1}</legend>
        <label>X<input className="w-full border px-1" type="number" name={`x${index}`} defaultValue={point.x} min={0} max={width} required step="any"/></label>
        <label>Y<input className="w-full border px-1" type="number" name={`y${index}`} defaultValue={point.y} min={0} max={height} required step="any"/></label>
      </fieldset>)}
      <button className="qc-button" data-qc-variant="secondary" type="submit">Apply position</button>
    </form>
  </details>;
}
