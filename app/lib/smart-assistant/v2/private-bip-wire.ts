/** Browser-safe reserved private lookup command. Never send it to the model turn. */
export function privateBipQuery(message:string):string|null {
 const match=/^\s*private knowledge\s*:\s*([\s\S]*)$/i.exec(message);
 return match?match[1].trim():null;
}
