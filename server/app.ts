import cookieParser from 'cookie-parser';
import express, { Router } from 'express';
import helmet from 'helmet';
import { attachUser, isReadRequest, requirePasswordChanged, requireUserOrGuest, type AuthedRequest } from './auth.js';
import { config } from './config.js';
import { pool } from './db/index.js';
import { addClient } from './events.js';
import { requireVisibleFeature } from './features.js';
import { currentUser, errorHandler, route } from './http.js';
import { authRouter } from './routes/auth.js';
import { calendarRouter } from './routes/calendar.js';
import { documentsRouter } from './routes/documents.js';
import { employeesRouter } from './routes/employees.js';
import { rahkaranRouter } from './routes/rahkaran.js';
import { crmRouter } from './routes/crm.js';
import { salesRouter } from './routes/sales.js';
import { moodsRouter } from './routes/moods.js';
import { newsRouter } from './routes/news.js';
import { notificationsRouter } from './routes/notifications.js';
import { pollsRouter } from './routes/polls.js';
import { rolesRouter } from './routes/roles.js';
import { settingsCentreRouter } from './routes/settingsCentre.js';
import { settingsRouter } from './routes/settings.js';
import { trainingsRouter } from './routes/trainings.js';
import { uploadsRouter } from './routes/uploads.js';
import { departmentPagesRouter } from './routes/departmentPages.js';
import { orgRouter } from './routes/org.js';
import { guidesRouter } from './routes/guides.js';
import { searchRouter } from './routes/search.js';
import { reportsRouter } from './routes/reports.js';
import { auditRouter } from './routes/audit.js';
import { suggestionsRouter } from './routes/suggestions.js';
import { todosRouter } from './routes/todos.js';
import { inboxRouter } from './routes/inbox.js';
import { tasksRouter } from './routes/tasks.js';
import { meetingsRouter } from './routes/meetings.js';
import { recruitmentRouter } from './routes/recruitment.js';
import { hrRouter } from './routes/hr.js';
import { hrCasesRouter } from './routes/hrCases.js';
import { processFormsRouter } from './routes/processForms.js';
import { hrPaymentsRouter } from './routes/hrPayments.js';
import { leavingRouter } from './routes/leaving.js';
import { hrRatingsRouter } from './routes/hrRatings.js';
import { orgChartRouter } from './routes/orgChart.js';
import { candidatesRouter } from './routes/candidates.js';
import { jobinjaRouter } from './routes/jobinja.js';
import { interviewsRouter } from './routes/interviews.js';
import { hiringRouter } from './routes/hiring.js';
import { applyRouter } from './routes/apply.js';
import { profilesRouter } from './routes/profiles.js';
import { onboardingRouter } from './routes/onboarding.js';
import { probationRouter } from './routes/probation.js';
import { kudosRouter } from './routes/kudos.js';
import { recognitionRouter } from './routes/recognition.js';
import { reactionsRouter } from './routes/reactions.js';
import { noticesRouter } from './routes/notices.js';
import { pushRouter } from './routes/push.js';
import { specialEventsRouter } from './routes/specialEvents.js';
import { eventHonorsRouter } from './routes/eventHonors.js';
import { eventAwardsRouter } from './routes/eventAwards.js';
import { eventSongsRouter } from './routes/eventSongs.js';
import { eventGamesRouter } from './routes/eventGames.js';
import { eventQuizRouter } from './routes/eventQuiz.js';
import { eventWishesRouter } from './routes/eventWishes.js';
import { eventKidsRouter } from './routes/eventKids.js';
import { eventTeamPhotosRouter } from './routes/eventTeamPhotos.js';
import { eventClosingRouter } from './routes/eventClosing.js';
import { eventScreenRouter } from './routes/eventScreen.js';
import { isPicture, requireUploadAccess } from './uploadAccess.js';
import { buildInfo, changelog } from './version.js';

/** Builds the API application. The static/Vite front-end is attached in server/index.ts. */
export function createApp() {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(
    helmet({
      // Vite's dev server injects inline scripts, so the CSP is only enforced in production.
      contentSecurityPolicy: config.isProduction
        ? {
            directives: {
              defaultSrc: ["'self'"],
              imgSrc: ["'self'", 'data:', 'blob:', 'http:', 'https:'],
              styleSrc: ["'self'", "'unsafe-inline'"],
              connectSrc: ["'self'"],
              upgradeInsecureRequests: config.cookieSecure ? [] : null,
            },
          }
        : false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/healthz', route(async (_req, res) => {
    await pool.query('select 1');
    const { version, build } = buildInfo();
    res.json({ status: 'ok', version, build });
  }));

  const api = Router();
  // Public: setup status, first-run setup, login/logout. /auth/me and change-password check the session themselves.
  api.use(authRouter);
  // Which version is running and what changed in it; shown in the footer, also on the login page.
  api.get('/version', (_req, res) => res.json(buildInfo()));
  api.get('/version/changelog', (_req, res) => res.json(changelog().slice(0, 15)));
  // The big screen of a special event has no account; it reads the event it was paired with (see the router).
  api.use(eventScreenRouter);
  // A job candidate opens their resume form through the personal link HR sent them (see the router).
  api.use(applyRouter);

  // Everything below requires a signed-in user who has replaced their temporary password,
  // except the read-only endpoints that visitors may open while guest access is enabled.
  api.use(attachUser, requireUserOrGuest(), requirePasswordChanged);
  // Parts of the portal that are switched off, or in preview for the pilot group, until they are introduced.
  api.use(requireVisibleFeature);
  api.get('/events', (req, res) => addClient(currentUser(req as AuthedRequest).id, res));
  api.use(employeesRouter);
  api.use(rahkaranRouter);
  api.use(salesRouter);
  api.use(crmRouter);
  api.use(newsRouter);
  api.use(pollsRouter);
  api.use(trainingsRouter);
  api.use(calendarRouter);
  api.use(moodsRouter);
  api.use(notificationsRouter);
  api.use(settingsCentreRouter);
  api.use(settingsRouter);
  api.use(rolesRouter);
  api.use(documentsRouter);
  api.use(guidesRouter);
  api.use(departmentPagesRouter);
  api.use(orgRouter);
  api.use(orgChartRouter);
  api.use(searchRouter);
  api.use(reportsRouter);
  api.use(auditRouter);
  api.use(suggestionsRouter);
  api.use(todosRouter);
  api.use(tasksRouter);
  api.use(inboxRouter);
  api.use(meetingsRouter);
  api.use(recruitmentRouter);
  api.use(hrRouter);
  api.use(hrCasesRouter);
  api.use(processFormsRouter);
  api.use(leavingRouter);
  api.use(hrRatingsRouter);
  api.use(hrPaymentsRouter);
  api.use(jobinjaRouter);
  api.use(candidatesRouter);
  api.use(interviewsRouter);
  api.use(hiringRouter);
  api.use(profilesRouter);
  api.use(onboardingRouter);
  api.use(probationRouter);
  api.use(kudosRouter);
  api.use(recognitionRouter);
  api.use(reactionsRouter);
  api.use(noticesRouter);
  api.use(pushRouter);
  api.use(specialEventsRouter);
  api.use(eventAwardsRouter);
  api.use(eventSongsRouter);
  api.use(eventGamesRouter);
  api.use(eventQuizRouter);
  api.use(eventWishesRouter);
  api.use(eventKidsRouter);
  api.use(eventTeamPhotosRouter);
  api.use(eventClosingRouter);
  api.use(eventHonorsRouter);
  api.use(uploadsRouter);
  api.use((_req, res) => res.status(404).json({ error: 'مسیر یافت نشد.' }));

  app.use('/api', api);

  // Uploaded files (news images, document downloads) follow the same rule as the API, and a file of a
  // document, news item or course opens only for those who see that item.
  app.use(
    '/uploads',
    attachUser,
    requireUserOrGuest(isReadRequest),
    requireUploadAccess,
    express.static(config.uploadDir, {
      index: false,
      dotfiles: 'deny',
      setHeaders: (res, filePath) => {
        if (isPicture(filePath)) return;
        res.setHeader('Content-Disposition', 'attachment');
        // Nothing between the server and the reader keeps a copy for someone else.
        res.setHeader('Cache-Control', 'private, no-cache');
      },
    }),
  );

  app.use(errorHandler);
  return app;
}
