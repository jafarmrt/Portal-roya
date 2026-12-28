import toast from 'react-hot-toast';
import { api, errorMessage } from './api';
import { mayLeavePage } from './leaveGuard';

/**
 * «مثل همکار عادی ببین»: an administrator always sees the parts that are only in preview, so their portal is never
 * the one colleagues have. The server answers this browser as an ordinary colleague until they come back; the page
 * is loaded afresh both ways, so nothing read with the other access stays on it.
 */
export async function viewPortalAs(as: 'colleague' | 'self') {
  if (!mayLeavePage()) return;
  try {
    await api.post('/api/auth/view', { as });
  } catch (err) {
    toast.error(errorMessage(err));
    return;
  }
  // The home page is where the difference is; coming back stays on the page they were looking at.
  if (as === 'colleague') window.location.hash = 'dashboard';
  window.location.reload();
}
