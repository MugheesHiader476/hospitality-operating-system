export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export function localDate(date = new Date(), timeZone?:string): string {
  if(timeZone){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date)
    const part=(type:string)=>parts.find(p=>p.type===type)!.value
    return part('year')+'-'+part('month')+'-'+part('day')
  }
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function databaseDate(value: string): Date {
  return new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? value.replace(' ', 'T') + 'Z' : value)
}

// Availability supplies an instant and its branch wall time. Send the matching
// offset back so a repeated daylight-saving hour retains the selected instant.
export function bookingTime(day:string,local:string,instant:string) {
  const start=day+'T'+local
  const minutes=Math.round((Date.parse(start+':00Z')-Date.parse(instant))/60000)
  const absolute=Math.abs(minutes)
  const offset=(minutes<0?'-':'+')+String(Math.floor(absolute/60)).padStart(2,'0')+':'+String(absolute%60).padStart(2,'0')
  return {start,offset}
}
