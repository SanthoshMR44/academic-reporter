const API_BASE = (typeof window.ACADEMIC_REPORTER_API_BASE === "string" ? window.ACADEMIC_REPORTER_API_BASE : "").replace(/\/$/, "");
async function api(path, options={}) {
  const url = /^https?:\/\//i.test(path) ? path : `${API_BASE}${path}`;
  const response = await fetch(url, {credentials:"same-origin", headers:{ "Content-Type":"application/json" }, ...options});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}
const loginForm=document.querySelector("#loginForm");
async function submitLogin(e){
  if(e)e.preventDefault();
  const loginForm=document.querySelector("#loginForm");
  const msg=document.querySelector("#authError");
  const button=loginForm.querySelector('button[type="submit"]');
  const originalLabel=button.textContent.trim();
  msg.className="form-message";
  msg.textContent="Signing in...";
  button.textContent="Signing in...";
  button.disabled=true;
  const body=Object.fromEntries(new FormData(loginForm));
  try{
    await api("/api/auth/login",{method:"POST",body:JSON.stringify(body)});
    window.location.replace("/index.html");
  }catch(err){
    msg.textContent=err.message;
    button.disabled=false;
    button.textContent=originalLabel;
  }
  return false;
}
window.submitLogin=submitLogin;
if(loginForm)loginForm.addEventListener("submit",submitLogin);
const registerForm=document.querySelector("#registerForm");
async function submitRegistration(e){
  if(e)e.preventDefault();
  const registerForm=document.querySelector("#registerForm");
  const msg=document.querySelector("#authError");
  const button=registerForm.querySelector('button[type="submit"]');
  const originalLabel=button.textContent.trim();
  msg.className="form-message";
  msg.textContent="Creating account...";
  button.textContent="Creating account...";
  button.disabled=true;
  const body=Object.fromEntries(new FormData(registerForm));
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)){msg.textContent="Enter a valid email address";button.disabled=false;button.textContent=originalLabel;return}
  if(body.password.length<6){msg.textContent="Password must be at least 6 characters";button.disabled=false;button.textContent=originalLabel;return}
  if(body.password!==body.confirmPassword){msg.textContent="Passwords do not match";button.disabled=false;button.textContent=originalLabel;return}
  try{
    await api("/api/auth/register",{method:"POST",body:JSON.stringify(body)});
    window.location.replace("/index.html");
  }catch(err){
    msg.textContent=err.message;
    button.disabled=false;
    button.textContent=originalLabel;
  }
  return false;
}
window.submitRegistration=submitRegistration;
if(registerForm)registerForm.addEventListener("submit",submitRegistration);
if (window.lucide) lucide.createIcons();
