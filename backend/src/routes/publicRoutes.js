import { Router } from 'express'
import { createPublicController } from '../controllers/publicController.js'

export function createPublicRoutes({
  publicController = createPublicController(),
  reportController,
  passwordRateLimiter,
  infaqConfirmationController,
  infaqRateLimiter,
  fileController,
}) {
  const publicRoutes = Router()

  publicRoutes.get('/content', publicController.getContent)
  publicRoutes.get('/agenda', publicController.getAgenda)
  publicRoutes.post('/report/check-password', passwordRateLimiter, reportController.postCheckPassword)
  publicRoutes.get('/finance/report', reportController.getReport)
  if (infaqConfirmationController) {
    const handlers = infaqRateLimiter
      ? [infaqRateLimiter, infaqConfirmationController.submitPublic]
      : [infaqConfirmationController.submitPublic]
    publicRoutes.post('/infaq-confirmations', ...handlers)
  }
  if (fileController) publicRoutes.get('/files/:target/:hash', fileController.show)

  return publicRoutes
}
