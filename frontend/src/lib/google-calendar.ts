/** Only navigate to Google's documented authorization endpoint. */
export function googleAuthorizationURL(value:unknown):string {
  if(typeof value!=="string")throw new Error("The calendar service returned an invalid authorization URL.");
  const url=new URL(value);
  if(url.origin!=="https://accounts.google.com"||url.pathname!=="/o/oauth2/v2/auth"||url.username||url.password)
    throw new Error("The calendar service returned an invalid authorization URL.");
  return url.href;
}

export function googleImportResult(query:URLSearchParams){
  const status=query.get("google_import");
  if(!status)return null;
  const count=(name:string)=>{const value=query.get(name)??"";return /^\d{1,9}$/.test(value)?Number(value):null;};
  const imported=count("imported"),skipped=count("skipped");
  const success=status==="success"&&imported!==null&&skipped!==null;
  const clean=new URLSearchParams(query);
  for(const key of ["google_import","imported","skipped"])clean.delete(key);
  return {success,query:clean,message:success?
    `Google Calendar import complete: ${imported} imported, ${skipped} skipped. All-day, unsupported and existing events are skipped.`:
    "Google Calendar import could not be completed. Try again; your existing blocks are unchanged."};
}
