"use strict";
const $ = (selector) => document.querySelector(selector);
async function api(url, options = {}) {
  const headers = options.body instanceof FormData ? {} : { "Content-Type": "application/json", ...(options.headers || {}) };
  const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "The operation could not be completed.");
  return data;
}
async function upload(file) {
  if (!file) return "";
  const form = new FormData(); form.append("file", file);
  return (await api("/api/admin/website/upload", { method: "POST", body: form })).url;
}
const fields = {
 pages:[["slug","Page Slug"],["title","Title (Bangla)"],["title_en","Title (English)"],["content","Details (Bangla)","textarea"],["content_en","Details (English)","textarea"],["active","Published","boolean"],["sort_order","Display Order","number"]],
 notices:[["title","Title (Bangla)"],["title_en","Title (English)"],["category","Category (Bangla)"],["category_en","Category (English)"],["body","Details (Bangla)","textarea"],["body_en","Details (English)","textarea"],["attachment_url","Current Attachment URL"],["attachment_file","Replace Attachment (Image/PDF)","file"],["published","Published","boolean"]],
 staff:[["name","Name (Bangla)"],["name_en","Name (English)"],["designation","Designation (Bangla)"],["designation_en","Designation (English)"],["department","Department (Bangla)"],["department_en","Department (English)"],["phone","Phone"],["photo_url","Current Photo URL"],["photo_file","Replace Photo","file"],["sort_order","Display Order","number"],["active","Active","boolean"]],
 gallery:[["title","Image Title (Bangla)"],["title_en","Title (English)"],["category","Category (Bangla)"],["category_en","Category (English)"],["image_url","Current Image URL"],["image_file","Replace Image","file"],["sort_order","Display Order","number"]],
 routines:[["title","Title (Bangla)"],["title_en","Title (English)"],["class_name","Class (Bangla)"],["class_name_en","Class (English)"],["file_url","Current PDF/Image URL"],["document_file","Replace PDF/Image","file"]],
 downloads:[["title","Title (Bangla)"],["title_en","Title (English)"],["category","Category (Bangla)"],["category_en","Category (English)"],["file_url","Current File URL"],["document_file","Replace File","file"]],
 menu:[["label","Menu Label (Bangla)"],["label_en","Menu Label (English)"],["url","Link / URL"],["sort_order","Display Order","number"],["open_new_tab","Open in New Tab","boolean"],["active","Active","boolean"]]
};
const resourceNames={pages:"Institution Page",notices:"Notice",staff:"Staff Information",gallery:"Gallery Image",routines:"Routine / Exam Schedule",downloads:"Study Material",menu:"Menu Link"};
const uploadTargets={attachment_file:"attachment_url",photo_file:"photo_url",image_file:"image_url",document_file:"file_url"};
const sectionFor={pages:"pages",notices:"notices",staff:"staff",gallery:"gallery",routines:"routines",downloads:"downloads",menu:"menu-links"};
const params=new URLSearchParams(location.search);
const resource=params.get("type"), id=params.get("id");
const form=$("#editForm"), fieldsHost=$("#editFields"), msg=$("#editMsg");
const sectionUrl=()=>"/pages/website-section.html?section="+encodeURIComponent(sectionFor[resource]||"settings");
function valueFor(item,field){
  if(item[field]!==undefined&&item[field]!==null&&String(item[field]).trim()!=="")return item[field];
  // Support older notice records that used alternate names for the details fields.
  if(resource==="notices"){
    const aliases={body:["details","details_bn","description","description_bn","notice_details","message","content"],body_en:["details_en","description_en","notice_details_en","message_en","content_en"]};
    for(const alias of aliases[field]||[])if(item[alias]!==undefined&&item[alias]!==null&&String(item[alias]).trim()!=="")return item[alias];
  }
  return item[field]??"";
}
function addField(field,label,type,value){
 const wrap=document.createElement("label");wrap.className="label";
 wrap.append(document.createTextNode(label));
 let input;
 if(type==="textarea"){input=document.createElement("textarea");input.rows=6;input.className="input mt-1 min-h-24 normal-case tracking-normal";input.value=String(value??"");}
 else if(type==="boolean"){input=document.createElement("select");input.className="input mt-1";for(const [v,t] of [["true","Yes"],["false","No"]]){const o=document.createElement("option");o.value=v;o.textContent=t;input.append(o);}input.value=String(value===true||value==="true"||value===1);}
 else {input=document.createElement("input");input.type=type==="file"?"file":type==="number"?"number":"text";input.className="input mt-1 normal-case tracking-normal";if(type==="file")input.accept=field==="attachment_file"||field==="document_file"?".pdf,image/*":"image/*";else input.value=String(value??"");}
 input.name=field;wrap.append(input);fieldsHost.append(wrap);
 if(type==="file"){const hint=document.createElement("p");hint.className="text-xs text-slate-500";hint.textContent="Optional. Leave empty to keep the existing file.";wrap.append(hint);}
}
async function load(){
 if(!fields[resource]||!id)throw new Error("Invalid edit link. Please return to Website Management and click Edit again.");
 $("#editTitle").textContent="Edit "+(resourceNames[resource]||"Information");
 $("#cancelEdit").href=sectionUrl();
 const result=await api("/api/admin/website/"+resource);
 const item=(result.items||[]).find(row=>String(row.id)===String(id));
 if(!item)throw new Error("The selected record could not be found.");
 for(const [field,label,type] of fields[resource])addField(field,label,type,valueFor(item,field));
}
form.addEventListener("submit",async event=>{
 event.preventDefault();const button=$("#saveEdit");button.disabled=true;msg.textContent="Saving changes...";
 try{
  const data={};
  for(const [field,,type] of fields[resource]){
   const input=form.elements.namedItem(field);
   if(type==="file"){const target=uploadTargets[field];const url=await upload(input.files[0]);if(url)data[target]=url;}
   else if(type==="boolean")data[field]=input.value==="true";
   else if(type==="number"){const n=Number(input.value||0);if(!Number.isFinite(n))throw new Error("Please enter a valid display order.");data[field]=n;}
   else data[field]=input.value;
  }
  await api("/api/admin/website/"+resource+"/"+encodeURIComponent(id),{method:"PUT",body:JSON.stringify(data)});
  msg.textContent="Information updated successfully.";button.textContent="Updated";
  setTimeout(()=>location.href=sectionUrl(),700);
 }catch(error){msg.textContent=error.message;button.disabled=false;}
});
App.shell("website").then(user=>{if(user)load().catch(error=>{msg.textContent=error.message;});});
