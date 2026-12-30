// The window of the extension's icon: where to find its box, and Chrome's permission for the address Jobinja
// keeps résumé files on, when that is one the extension was not made with.
const at = (id) => document.getElementById(id);
at('portal').href = self.ROYA_PORTAL;
at('version').textContent = `نسخهٔ ${chrome.runtime.getManifest().version}`;

chrome.storage.local.get('askFor').then(({ askFor }) => {
  if (!askFor) return;
  at('host').textContent = askFor;
  at('ask').hidden = false;
  at('how').hidden = true;
  at('allow').addEventListener('click', async () => {
    if (!(await chrome.permissions.request({ origins: [`https://${askFor}/*`] }))) return;
    await chrome.storage.local.remove('askFor');
    at('ask').hidden = true;
    at('how').hidden = false;
    at('how').textContent = 'اجازه داده شد. به صفحهٔ جابینجا برگردید و دوباره بفرستید.';
  });
});
