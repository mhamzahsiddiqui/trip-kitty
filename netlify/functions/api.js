// Netlify Function: wraps the Express app so the whole Node.js backend runs serverless.
import serverless from 'serverless-http';
import { createApp } from '../../server/app.js';

export const handler = serverless(createApp());
