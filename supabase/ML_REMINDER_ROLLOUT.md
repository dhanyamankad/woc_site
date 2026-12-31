# Manual final ML subtrack reminders

1. Apply `supabase/migrations/202612310001_manual_ml_reminders.sql` in Supabase SQL Editor **before** deploying the application change. This migration alone sends no emails and changes no existing selection deadline.
2. Deploy the application and sign in as an authorized MSTC administrator. Open **Machine Learning → ML Overview → Pathway assignments → Final ML subtrack reminder**.
3. The deadline date defaults to today in IST, with a cutoff of 11:59 PM IST. Select individual pending students or use Send reminder to all pending. Confirm the count and deadline. Only currently eligible pending cycles receive a job; duplicate clicks cannot queue another final reminder for the same cycle.
4. Queuing creates an explicit selection deadline for the recipients and reopens expired selection until that deadline. Students who select before the worker claims a reminder will not receive it. The existing production email worker handles delivery, retries and delivery receipts; no separate Gmail integration is required. Check statuses in the assignment table. Do not automatically retry uncertain deliveries.
5. After the deadline, use the existing manual Track A assignment and separate confirmation-email flow. Reminder sending never assigns a track automatically.

Test in a disposable environment and verify the existing scheduled worker is enabled in production before queuing live reminders.
