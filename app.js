import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

// Вставь URL и anon key своего бесплатного проекта Supabase в config.js.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: window.localStorage
  }
});
const $ = s => document.querySelector(s);
let mode="login", tab="chats", me=null, activeChat=null, channel=null, people=[], stickerCache=[];
const toast = t => {const el=$("#toast");el.textContent=t;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600)};
const esc = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function authMode(m){mode=m;document.querySelectorAll("[data-auth]").forEach(b=>b.classList.toggle("selected",b.dataset.auth===m));$("#name-wrap").classList.toggle("hidden",m!=="signup");$("#auth-submit").textContent=m==="signup"?"Создать аккаунт":"Войти"}
document.querySelectorAll("[data-auth]").forEach(b=>b.onclick=()=>authMode(b.dataset.auth));
$("#auth-form").onsubmit=async e=>{e.preventDefault();const email=$("#email").value.trim(),password=$("#password").value;$("#auth-submit").disabled=true;
 try{let r;if(mode==="signup"){r=await supabase.auth.signUp({email,password,options:{data:{display_name:$("#display-name").value.trim()||email.split("@")[0]}}});if(r.error)throw r.error;if(!r.data.session){toast("Проверь почту и подтверди регистрацию.");return}}
 else {r=await supabase.auth.signInWithPassword({email,password});if(r.error)throw r.error} await boot();}catch(err){toast(err.message||"Не удалось войти")}finally{$("#auth-submit").disabled=false}};
$("#logout").onclick=async()=>{await supabase.auth.signOut();location.reload()};
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{tab=b.dataset.tab;renderTab()});
async function boot(){
  $("#auth").classList.add("hidden");
  $("#messenger").classList.add("hidden");

  const { data: { session }, error } = await supabase.auth.getSession();

  if (error || !session) {
    $("#auth").classList.remove("hidden");
    return;
  }

  me = session.user;

  $("#messenger").classList.remove("hidden");
  $("#logout").classList.remove("hidden");

  await ensureProfile();
  await renderTab();
}
async function ensureProfile(){
  const {data,error}=await supabase
    .from("profiles")
    .select("id")
    .eq("id",me.id)
    .maybeSingle();

  if(error){
    console.warn(error);
    return;
  }

  if(!data){
    const name=me.user_metadata?.display_name||me.email.split("@")[0];
    const result=await supabase.from("profiles").insert({
      id:me.id,
      display_name:name
    });
    if(result.error) console.warn(result.error);
  }
}

async function renderTab(){
  document.querySelectorAll("[data-tab]").forEach(b=>{
    b.classList.toggle("active",b.dataset.tab===tab);
  });

  $("#view").innerHTML='<div class="empty">Загружаем…</div>';

  if(tab==="chats") await chatsView();
  else if(tab==="friends") await peopleView();
  else if(tab==="stickers") await stickersView();
  else if(tab==="profile") await profileView();
}

async function chatsView(){
  activeChat=null;

  const {data:rows,error}=await supabase
    .from("messages")
    .select("id,sender_id,receiver_id,body,sticker_id,created_at")
    .or(`sender_id.eq.${me.id},receiver_id.eq.${me.id}`)
    .order("created_at",{ascending:false})
    .limit(150);

  if(error){
    $("#view").innerHTML=`<p class=empty>${esc(error.message)}</p>`;
    return;
  }

  const ids=[...new Set((rows||[]).map(x=>
    x.sender_id===me.id?x.receiver_id:x.sender_id
  ))];

  let names={};

  if(ids.length){
    const {data}=await supabase
      .from("profiles")
      .select("id,display_name")
      .in("id",ids);

    (data||[]).forEach(p=>names[p.id]=p.display_name);
  }

  let latest={};

  (rows||[]).forEach(m=>{
    const id=m.sender_id===me.id?m.receiver_id:m.sender_id;
    if(!latest[id]) latest[id]=m;
  });

  $("#view").innerHTML=`
    <div class=heading>Чаты</div>
    ${ids.length?ids.map(id=>`
      <div class=row data-open="${id}">
        <div class=avatar>💬</div>
        <div class=row-main>
          <strong>${esc(names[id]||"Пользователь")}</strong>
          <small>${esc(latest[id]?.body||"Стикер")}</small>
        </div>
        <span class=muted>›</span>
      </div>
    `).join(""):`
      <div class=empty>Пока нет чатов. Найди друзей во вкладке «Люди».</div>
    `}
  `;

  $("#view").querySelectorAll("[data-open]").forEach(el=>{
    el.onclick=()=>openChat(el.dataset.open,names[el.dataset.open]||"Чат");
  });
}

async function peopleView(){
  const {data,error}=await supabase
    .from("profiles")
    .select("id,display_name")
    .neq("id",me.id)
    .order("display_name")
    .limit(100);

  people=data||[];

  $("#view").innerHTML=`
    <div class=heading>Найти друзей</div>
    <input id=people-search class=search placeholder="Поиск по имени">
    <div id=people-list></div>
  `;

  const draw=()=>{
    const search=$("#people-search").value.toLowerCase();

    $("#people-list").innerHTML=people
      .filter(p=>(p.display_name||"").toLowerCase().includes(search))
      .map(p=>`
        <div class=row>
          <div class=avatar>🙂</div>
          <div class=row-main>
            <strong>${esc(p.display_name||"Пользователь")}</strong>
            <small>${esc(p.id.slice(0,8))}</small>
          </div>
          <button class=pill data-chat="${p.id}">Написать</button>
        </div>
      `).join("")||`
        <div class=empty>${error?esc(error.message):"Пользователей пока нет"}</div>
      `;

    $("#people-list").querySelectorAll("[data-chat]").forEach(b=>{
      b.onclick=()=>openChat(
        b.dataset.chat,
        people.find(p=>p.id===b.dataset.chat)?.display_name||"Чат"
      );
    });
  };

  $("#people-search").oninput=draw;
  draw();
}

async function openChat(id,name){
  activeChat={id,name};
  tab="chats";

  document.querySelectorAll("[data-tab]").forEach(b=>{
    b.classList.toggle("active",b.dataset.tab==="chats");
  });

  await chatView();

  if(channel) await supabase.removeChannel(channel);

  channel=supabase
    .channel("chat-"+[me.id,id].sort().join("-"))
    .on("postgres_changes",{
      event:"INSERT",
      schema:"public",
      table:"messages"
    },payload=>{
      const m=payload.new;
      if(
        (m.sender_id===me.id&&m.receiver_id===id)||
        (m.sender_id===id&&m.receiver_id===me.id)
      ) appendMessage(m);
    })
    .subscribe();
}

async function chatView(){
  $("#view").innerHTML='<div class=empty>Загружаем сообщения…</div>';

  const {data,error}=await supabase
    .from("messages")
    .select("*")
    .or(`and(sender_id.eq.${me.id},receiver_id.eq.${activeChat.id}),and(sender_id.eq.${activeChat.id},receiver_id.eq.${me.id})`)
    .order("created_at",{ascending:true})
    .limit(300);

  $("#view").innerHTML=`
    <div class=chat>
      <div class=chat-head>
        <button id=back>‹ Назад</button>
        <div class=avatar>🙂</div>
        <strong>${esc(activeChat.name)}</strong>
      </div>
      <div class=messages id=messages>
        ${error?esc(error.message):(data||[]).map(messageHTML).join("")}
      </div>
      <form class=composer id=send-form>
        <input id=message-input maxlength=4000 placeholder="Сообщение…" autocomplete=off>
        <button type=button id=sticker-shortcut title="Стикеры">☺</button>
        <button type=submit>➤</button>
      </form>
    </div>
  `;

  $("#back").onclick=()=>{
    if(channel) supabase.removeChannel(channel);
    channel=null;
    activeChat=null;
    chatsView();
  };

  $("#send-form").onsubmit=sendText;

  $("#sticker-shortcut").onclick=()=>{
    tab="stickers";
    renderTab();
  };

  $("#messages").scrollTop=999999;
}

function messageHTML(m){
  return `<div class="bubble ${m.sender_id===me.id?"mine":""}">${m.body?esc(m.body):m.sticker_id?`<span class=sticker-bubble>🔊</span>`:""}</div>`;
}

function appendMessage(m){
  const box=$("#messages");
  if(!box)return;
  box.insertAdjacentHTML("beforeend",messageHTML(m));
  box.scrollTop=box.scrollHeight;
}

async function sendText(e){
  e.preventDefault();

  const input=$("#message-input");
  const body=input.value.trim();

  if(!body)return;

  input.value="";

  const {error}=await supabase.from("messages").insert({
    sender_id:me.id,
    receiver_id:activeChat.id,
    body
  });

  if(error) toast(error.message);
}

async function stickersView(){
  const {data,error}=await supabase
    .from("stickers")
    .select("*")
    .eq("owner_id",me.id)
    .order("created_at",{ascending:false});

  stickerCache=data||[];

  $("#view").innerHTML=`
    <div class=heading>Мои стикеры</div>
    <div class=form-card>
      <strong>Создать звуковой стикер</strong>
      <label>Эмодзи или название
        <input id=sticker-emoji maxlength=12 placeholder="🐸">
      </label>
      <label>Звуковой файл
        <input id=sticker-audio type=file accept="audio/*" capture>
      </label>
      <p class=hint>Можно записать звук на телефоне или выбрать аудиофайл. Форматы зависят от браузера.</p>
      <button class=primary id=add-sticker>Добавить стикер</button>
    </div>
    <div class=sticker-grid>
      ${stickerCache.map(s=>`
        <button class=sticker data-play="${s.id}">
          ${esc(s.emoji)}<small>▶ звук</small>
        </button>
      `).join("")}
    </div>
    ${error?esc(error.message):""}
  `;

  $("#add-sticker").onclick=uploadSticker;

  $("#view").querySelectorAll("[data-play]").forEach(b=>{
    b.onclick=()=>playSticker(stickerCache.find(s=>s.id===b.dataset.play));
  });
}

async function uploadSticker(){
  const emoji=$("#sticker-emoji").value.trim();
  const file=$("#sticker-audio").files[0];

  if(!emoji||!file){
    toast("Добавь эмодзи и звуковой файл");
    return;
  }

  if(file.size>5*1024*1024){
    toast("Файл должен быть меньше 5 МБ");
    return;
  }

  const id=crypto.randomUUID();
  const path=`${me.id}/${id}-${file.name.replace(/[^a-zA-Z0-9._-]/g,"_")}`;

  const up=await supabase.storage
    .from("sticker-audio")
    .upload(path,file,{upsert:false});

  if(up.error){
    toast(up.error.message);
    return;
  }

  const {error}=await supabase.from("stickers").insert({
    id,
    owner_id:me.id,
    emoji,
    audio_path:path
  });

  if(error){
    toast(error.message);
    return;
  }

  toast("Стикер добавлен!");
  await stickersView();
}

async function playSticker(s){
  if(!s)return;

  const {data,error}=await supabase.storage
    .from("sticker-audio")
    .createSignedUrl(s.audio_path,60);

  if(error){
    toast(error.message);
    return;
  }

  new Audio(data.signedUrl).play()
    .catch(()=>toast("Нажми ещё раз, чтобы разрешить звук"));
}

async function profileView(){
  const {data,error}=await supabase
    .from("profiles")
    .select("*")
    .eq("id",me.id)
    .single();

  if(error){
    $("#view").innerHTML=`<p class=empty>${esc(error.message)}</p>`;
    return;
  }

  $("#view").innerHTML=`
    <div class=heading>Профиль</div>
    <div class=form-card>
      <div class=avatar style="width:76px;height:76px">🙂</div>
      <label>Имя
        <input id=profile-name maxlength=32 value="${esc(data?.display_name||"")}">
      </label>
      <p class=hint>Твой email: ${esc(me.email)}</p>
      <button class=primary id=save-profile>Сохранить</button>
      <p class=hint>Твой ID: ${me.id}</p>
    </div>
  `;

  $("#save-profile").onclick=async()=>{
    const display_name=$("#profile-name").value.trim();

    if(!display_name)return toast("Введи имя");

    const {error}=await supabase.from("profiles").upsert({
      id:me.id,
      display_name
    });

    toast(error?.message||"Профиль сохранён");
  };
}

let bootPromise=null;

async function boot(){
  if(bootPromise)return bootPromise;

  bootPromise=(async()=>{
    const {data:{session},error}=await supabase.auth.getSession();

    if(error||!session){
      me=null;
      $("#messenger").classList.add("hidden");
      $("#auth").classList.remove("hidden");
      $("#logout").classList.add("hidden");
      return;
    }

    me=session.user;

    $("#auth").classList.add("hidden");
    $("#messenger").classList.remove("hidden");
    $("#logout").classList.remove("hidden");

    // Проверяем профиль в фоне, не задерживая открытие чатов.
    ensureProfile();

    await renderTab();
  })();

  try{
    await bootPromise;
  }finally{
    bootPromise=null;
  }
}

supabase.auth.onAuthStateChange((event,session)=>{
  if(session&&!me){
    boot();
  }else if(!session){
    me=null;
    $("#messenger").classList.add("hidden");
    $("#auth").classList.remove("hidden");
    $("#logout").classList.add("hidden");
  }
});

if("serviceWorker" in navigator){
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
}

boot();
