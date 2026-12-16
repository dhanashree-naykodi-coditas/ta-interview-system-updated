// Public surface of CHK (docs/modules/CHK/design.md). CHK calls AUD, CAND, INT, SET and VIS; VIS
// reaches CHK only through the VisitLifecycleHandler port that `PhotoService.lifecycleHandler()` implements.
export { CheckInService, type CheckInServiceDeps } from './internal/check-in-service.js';
export { PhotoService, type PhotoServiceDeps } from './internal/photo-service.js';
export { MAX_PHOTO_BYTES } from './internal/jpeg.js';
export { generatePhotoKey, loadPhotoKeys, type PhotoKey } from './internal/photo-keys.js';
