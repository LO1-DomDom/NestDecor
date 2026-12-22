# Monitoring integration notes

Integrated the monitoring branch on top of the live AI plan and progressive UI.
- Set the existing monitoring environment variables according to MONITORING.md.
- In development, or with EXPO_PUBLIC_MONITORING_DEBUG=true in a test build, long-press NestDecor on the home header to toggle the group's local log panel.
- Successful and failed polls are both recorded so API error rates include the actual request denominator. The local log is rolling (500 events); export after each testing session.
- The app uses actual live/demo/mock provider settings, not necessarily the original mock. Describe the mode used in evaluation.
- Obtain participant consent for analytics and explain that photos are uploaded to NestDecor/Gemini for analysis. Do not claim that image processing is entirely on device.
- Validate monitoring events, JS/native crash reporting and live API on the actual build before collecting data. Do not claim that analytics is configured without dashboard evidence.
