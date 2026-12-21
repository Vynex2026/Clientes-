(function(){
  const SUPABASE_URL='https://chntlppaktgbvgxbhzvz.supabase.co';
  const SUPABASE_KEY='sb_publishable_2eoupyX2rHxauHM3X77qCw_BVlZedWk';
  let client=null, user=null, profile=null, syncing=false;
  const AGENDA='ci_agenda_events_v1';
  function getClient(){if(!client){if(!window.supabase?.createClient)throw new Error('Biblioteca do Supabase não carregada.');client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})}return client}
  function mapClient(r){return {...(r.data||{}),id:/^\d+$/.test(r.id)?Number(r.id):r.id,name:r.name,stage:r.stage,priority:r.priority,due_date:r.due_date||null,date:r.due_date||r.data?.date||'',assignees:r.assignees||[]}}
  async function load(){
    const sb=getClient();
    const localClients=JSON.parse(localStorage.getItem('ci_clients_v3')||'[]');
    const localIdeas=JSON.parse(localStorage.getItem('ci_ideas_v3')||'[]');
    const localAgenda=JSON.parse(localStorage.getItem(AGENDA)||'[]');
    const [existingC,existingI,existingA]=await Promise.all([
      sb.from('clients').select('id'),sb.from('ideas').select('id'),sb.from('agenda_events').select('id')
    ]);
    for(const x of [existingC,existingI,existingA])if(x.error)throw x.error;
    const cIds=new Set((existingC.data||[]).map(x=>String(x.id))),iIds=new Set((existingI.data||[]).map(x=>String(x.id))),aIds=new Set((existingA.data||[]).map(x=>String(x.id)));
    const missingC=localClients.filter(x=>!cIds.has(String(x.id)));
    const missingI=localIdeas.filter(x=>!iIds.has(String(x.id)));
    const missingA=localAgenda.filter(x=>!aIds.has(String(x.id)));
    if(missingC.length){const r=await sb.from('clients').insert(missingC.map(x=>({id:String(x.id),name:x.name,stage:x.stage||'Novo cliente',priority:x.priority||'medium',due_date:x.date||null,assignees:x.assignees||[],data:x,created_by:user.id,updated_by:user.id})));if(r.error)throw r.error}
    if(missingI.length){const r=await sb.from('ideas').insert(missingI.map(x=>({id:String(x.id),title:x.title||'Ideia',status:x.status||'Nova',data:x,created_by:user.id,updated_by:user.id})));if(r.error)throw r.error}
    if(missingA.length){const r=await sb.from('agenda_events').insert(missingA.map(x=>({id:String(x.id),client_id:x.clientId==null?null:String(x.clientId),event_date:x.date,event_time:x.time||null,owner_email:x.ownerEmail||null,data:x,created_by:user.id,updated_by:user.id})));if(r.error)throw r.error}
    const [c,i,a,p]=await Promise.all([
      sb.from('clients').select('*').order('created_at'),
      sb.from('ideas').select('*').order('created_at'),
      sb.from('agenda_events').select('*').order('event_date'),
      sb.from('profiles').select('id,full_name,email,role,blocked').order('full_name')
    ]);
    for(const x of [c,i,a,p])if(x.error)throw x.error;
    const clients=(c.data||[]).map(mapClient);
    const ideas=(i.data||[]).map(r=>({...r.data,id:/^\d+$/.test(r.id)?Number(r.id):r.id,title:r.title,status:r.status}));
    const agenda=(a.data||[]).map(r=>({...r.data,id:/^\d+$/.test(r.id)?Number(r.id):r.id,clientId:r.client_id,event_date:r.event_date,date:r.event_date,time:r.event_time||r.data?.time||'',ownerEmail:r.owner_email||''}));
    localStorage.setItem('ci_clients_v3',JSON.stringify(clients));
    localStorage.setItem('ci_ideas_v3',JSON.stringify(ideas));
    localStorage.setItem(AGENDA,JSON.stringify(agenda));
    localStorage.setItem('ci_demo_users_v1',JSON.stringify((p.data||[]).map(x=>({id:x.id,name:x.full_name,email:x.email,role:x.role,blocked:x.blocked}))));
    return {clients,ideas,agenda,users:p.data||[]};
  }
  async function sync(){
    if(syncing||!user)return; syncing=true;
    try{
      const sb=getClient();
      const clients=JSON.parse(localStorage.getItem('ci_clients_v3')||'[]');
      const ideas=JSON.parse(localStorage.getItem('ci_ideas_v3')||'[]');
      const agenda=JSON.parse(localStorage.getItem(AGENDA)||'[]');
      if(clients.length){const rows=clients.map(x=>({id:String(x.id),name:x.name,stage:x.stage||'Novo cliente',priority:x.priority||'medium',due_date:x.date||null,assignees:x.assignees||[],data:x,updated_by:user.id}));const r=await sb.from('clients').upsert(rows);if(r.error)throw r.error}
      if(ideas.length){const rows=ideas.map(x=>({id:String(x.id),title:x.title||'Ideia',status:x.status||'Nova',data:x,updated_by:user.id}));const r=await sb.from('ideas').upsert(rows);if(r.error)throw r.error}
      if(agenda.length){const rows=agenda.map(x=>({id:String(x.id),client_id:x.clientId==null?null:String(x.clientId),event_date:x.date,event_time:x.time||null,owner_email:x.ownerEmail||null,data:x,updated_by:user.id}));const r=await sb.from('agenda_events').upsert(rows);if(r.error)throw r.error}
    }finally{syncing=false}
  }
  async function signIn(email,password){
    const sb=getClient(),r=await sb.auth.signInWithPassword({email,password});if(r.error)throw r.error;
    user=r.data.user;
    const p=await sb.from('profiles').select('*').eq('id',user.id).single();if(p.error)throw p.error;
    profile=p.data;if(profile.blocked){await sb.auth.signOut();user=null;throw new Error('Seu usuário está bloqueado. Fale com o administrador.')}
    await load();subscribe();return {user,profile};
  }
  async function restore(){
    const sb=getClient(),r=await sb.auth.getSession();if(r.error)throw r.error;
    user=r.data.session?.user||null;if(!user)return null;
    const p=await sb.from('profiles').select('*').eq('id',user.id).single();if(p.error)throw p.error;
    profile=p.data;if(profile.blocked){await sb.auth.signOut();user=null;return null}
    await load();subscribe();return {user,profile};
  }
  async function signOut(){const sb=getClient();await sync();await sb.auth.signOut();user=null;profile=null}
  async function createUser({name,email,password}){
    if(profile?.role!=='Administrador'||profile?.blocked)throw new Error('Somente o administrador pode cadastrar usuários.');
    const sb=getClient(),session=await sb.auth.getSession();
    if(session.error)throw session.error;
    const token=session.data.session?.access_token;
    if(!token)throw new Error('Sua sessão expirou. Entre novamente.');
    const response=await fetch(SUPABASE_URL+'/functions/v1/admin-create-user',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':SUPABASE_KEY},body:JSON.stringify({name,email,password})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||'Não foi possível cadastrar o usuário.');
    await load();
    return result.user;
  }
  function setProfile(p){profile=p;user={id:p.id,email:p.email}}
  function subscribe(){
    const sb=getClient();
    if(window.__ciRealtimeChannel)sb.removeChannel(window.__ciRealtimeChannel);
    window.__ciRealtimeChannel=sb.channel('ci-shared-data')
      .on('postgres_changes',{event:'*',schema:'public',table:'clients'},payload=>{if(payload.new?.updated_by===user?.id)return;refreshFromRealtime()})
      .on('postgres_changes',{event:'*',schema:'public',table:'ideas'},payload=>{if(payload.new?.updated_by===user?.id)return;refreshFromRealtime()})
      .on('postgres_changes',{event:'*',schema:'public',table:'agenda_events'},payload=>{if(payload.new?.updated_by===user?.id)return;refreshFromRealtime()})
      .subscribe();
  }
  let refreshTimer=null;
  function refreshFromRealtime(){clearTimeout(refreshTimer);refreshTimer=setTimeout(async()=>{try{await load();window.dispatchEvent(new CustomEvent('ci:data-updated'));if(typeof window.refreshSharedData==='function')window.refreshSharedData()}catch(e){console.error('Atualização em tempo real falhou:',e)}},500)}
  window.CIAuth={signIn,restore,signOut,createUser,get user(){return user},get profile(){return profile},setProfile};
  window.CIData={load,sync};
})();