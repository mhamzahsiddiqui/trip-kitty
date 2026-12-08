// Netlify Function: wraps the Express app so the whole Node.js backend runs serverless.
import serverless from 'serverless-http';
import { createApp } from '../../server/app';

export const handler = serverless(createApp());
