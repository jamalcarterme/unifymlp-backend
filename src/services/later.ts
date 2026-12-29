import { Job } from '../models';
// With ?async=1 the reply is immediate and the work carries on, so a slow AI call can't time out the connection.
export const later = (handler: (req: any, res: any) => Promise<unknown>) => async (req: any, res: any) => {
  if (!req.query.async) return handler(req, res);
  const job = await Job.create({ owner: req.user.id, done: false });
  res.status(202).json({ jobId: job.id });
  let result: unknown;
  const reply: any = { status: () => reply, json: (v: unknown) => { result = v; } };
  try { await handler(req, reply); await Job.updateOne({ _id: job._id }, { done: true, result }); }
  catch (e: any) {
    console.error('Job failed:', e.message);
    await Job.updateOne({ _id: job._id }, { done: true, code: e.status || 500, error: e.status && e.status !== 500 ? e.message : 'Something went wrong' }).catch(() => {});
  }
};
