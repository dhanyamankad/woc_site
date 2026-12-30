# ML pathway email rollout

Before merging the application change, run `202612300004_ml_pathway_notifications.sql` in the production Supabase SQL Editor. It changes RPC functions and cancels outdated queued/failed ML reminder jobs; it does not allocate students or send email.

On the deployed site, go to the ML Overview in administration and confirm that Track A and Track B each have their own valid WhatsApp invitation link. No shared-ML-group fallback is used for confirmations.

* Category publication queues an initial ML email without a WhatsApp link. The single 24-hour deadline starts when SMTP accepts that initial email.
* A student's confirmed self-selection transaction queues one confirmation on the existing email outbox. Existing worker scheduling and delivery configuration are required for actual delivery.
* The admin can select overdue participants and assign Track A, or assign/reassign published ML participants between A and B individually or in bulk. Reassignment preserves old progress in archived history. Assignment deliberately does not send email.
* Refresh the overview, select assigned participants with no confirmation queued, and queue their emails. Confirmed selections cannot generate duplicate notifications for the same cycle. Failed deliveries have a retry; uncertain deliveries require mailbox verification. An in-flight pathway email briefly blocks reassignment to avoid knowingly sending stale track details.
* The pre-existing test suite was updated for the revised deadline and notification behavior; run it against a disposable database, never against production.
