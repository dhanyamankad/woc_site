# WoC 9.0 allocation rollout

1. Run migration `migrations/202612300003_atomic_allocation_plan.sql` in the existing Supabase project before using the new Apply action.
2. After deployment, open Admin > Track Allocation and try **Recommend balanced allocation**. This is read-only and includes all active eligible unassigned registrations, not just selected/filtered participants.
3. After registration closes, refresh and generate a new recommendation. The preview uses the exact database order (created_at, then UUID), Python first-choice priority, preference rounds 1–4 for non-Python tracks, and Python fallback only for eligible first years who ranked it.
4. The recommendation tests 55–75 seats per non-Python track (unless existing allocations require a higher floor). It minimizes waitlist, then unnecessary Python fallback, then non-Python size gap, then maximizes P1 and P1/P2 satisfaction. You can edit the three limits and choose **Preview using entered limits**. Python stays unlimited.
5. Review proposed students, counts and waitlist. **Apply confirmed allocation** is available only when registration is closed. It rechecks the reviewed snapshot, and atomically commits seat limits and the batch. Existing assignments, rejected/archived participants and waitlisted students are not changed. Batch limit: 500 new allocations.
6. Refresh directory and check counts. Review Allotments & Emails separately; this allocation action does not publish ML pathway allotments or send email.

Do not run Apply before closing registrations; no automatic midnight action is scheduled. The SQL migration creates the guarded RPC, but does not change participant rows or capacity values.
