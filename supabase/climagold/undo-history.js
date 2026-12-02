// Journal lives in the same transactional hall state as the entries.
export function stable(value) {
  if (Array.isArray(value)) return '['+value.map(stable).join(',')+']';
  if (value && typeof value==='object') return '{'+Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>JSON.stringify(k)+':'+stable(value[k])).join(',')+'}';
  return JSON.stringify(value===undefined?null:value);
}
function entries(state){return Array.isArray(state.entries)?state.entries:[];}
function meta(state){return state._entry_undo||{revisions:{},history:[]};}
function dependencies(state,names,ids){
  const revisions=meta(state).revisions||{}, result={};
  entries(state).forEach(e=>{if(ids.includes(String(e.id))||(e.employees||[]).some(n=>names.includes(n)))result[String(e.id)]=revisions[String(e.id)]||null;});
  return result;
}
export function recordEntryChange(before,state,actor,mode='track'){
  if(mode==='undo')return;
  if(mode==='reset'){delete state._entry_undo;return;}
  const oldMeta=structuredClone(meta(before));oldMeta.revisions=oldMeta.revisions||{};oldMeta.history=oldMeta.history||[];
  const previous=new Map(entries(before).map(e=>[String(e.id),e])),current=new Map(entries(state).map(e=>[String(e.id),e]));
  const changes=[];
  for(const id of new Set([...previous.keys(),...current.keys()])){
    const a=previous.get(id)||null,b=current.get(id)||null;
    if(stable(a)===stable(b))continue;
    const beforeRevision=oldMeta.revisions[id]||null,afterRevision=crypto.randomUUID();
    changes.push({id,before:a,after:b,before_revision:beforeRevision,after_revision:afterRevision});oldMeta.revisions[id]=afterRevision;
  }
  state._entry_undo=oldMeta;
  if(mode==='record'&&changes.length){
    const names=[...new Set(changes.flatMap(c=>[...(c.before?.employees||[]),...(c.after?.employees||[])]))];
    const change={token:crypto.randomUUID(),at:new Date().toISOString(),by:actor,changes:structuredClone(changes),employees:names,guard:dependencies(state,names,changes.map(c=>c.id)),undone_at:null};
    oldMeta.history.unshift(change);oldMeta.history=oldMeta.history.slice(0,50);
  }
}
function lastChange(state){return (meta(state).history||[]).find(h=>!h.undone_at)||null;}
function blocked(state,change){
  if(stable(dependencies(state,change.employees,change.changes.map(c=>c.id)))!==stable(change.guard))return 'Po tym zapisie zmieniono wpis lub inną pracę tych pracowników. Cofnięcie zostało zablokowane, aby zachować późniejsze zmiany.';
  for(const c of change.changes){
    const current=entries(state).find(e=>String(e.id)===c.id)||null;
    if(stable(current)!==stable(c.after))return 'Wpis został później zmieniony. Nie można bezpiecznie cofnąć tej operacji.';
  }
  return '';
}
export function previewEntryUndo(state){
  const c=lastChange(state);if(!c)return {change:null};
  return {change:{token:c.token,at:c.at,by:c.by,blocked:blocked(state,c),entries:c.changes.map(x=>({before:x.before,after:x.after}))}};
}
export function undoEntryChange(state,token,actor){
  const known=(meta(state).history||[]).find(h=>h.token===token);
  if(known?.undone_at)return {ok:true,already_undone:true};
  const c=lastChange(state);
  const fail=m=>{throw Object.assign(new Error(m),{status:409});};
  if(!c||c.token!==token)fail('Lista zmian jest już inna. Otwórz ponownie okno cofania.');
  const reason=blocked(state,c);if(reason)fail(reason);
  for(const x of c.changes){
    const i=entries(state).findIndex(e=>String(e.id)===x.id);
    if(x.before){if(i>=0)state.entries[i]=structuredClone(x.before);else state.entries.unshift(structuredClone(x.before));}
    else if(i>=0)state.entries.splice(i,1);
    meta(state).revisions[x.id]=x.before_revision;
  }
  c.undone_at=new Date().toISOString();c.undone_by=actor;
  return {ok:true};
}

