import express from 'express';
import cors from 'cors';
import authRouter from './routes/auth.js';
import communitiesRouter from './routes/communities.js';
import matchesRouter from './routes/matches.js';
import activityRouter from './routes/activity.js';
import { errorHandler } from './middleware.js';

const app=express();
app.use(cors({origin:(process.env.FRONTEND_ORIGIN||'http://localhost:5173').split(',').map(x=>x.trim()),credentials:false}));
app.use(express.json({limit:'3mb'}));
app.get('/api/health',(req,res)=>res.json({status:'ok',message:'Footscape backend is running'}));
app.use('/api/auth',authRouter);
app.use('/api/communities',communitiesRouter);
app.use('/api/matches',matchesRouter);
app.use('/api/activity',activityRouter);
app.use((req,res)=>res.status(404).json({error:'API route not found.'}));
app.use(errorHandler);
export default app;
