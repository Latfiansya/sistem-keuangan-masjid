import { defaultInfaqConfirmationService } from '../services/infaqConfirmationService.js'

// Controller HTTP Konfirmasi Infaq (publik dan admin).
export function createInfaqConfirmationController(service = defaultInfaqConfirmationService) {
  return {
    async submitPublic(req, res, next) {
      try {
        const data = await service.submitPublicConfirmation(req.body)
        res.status(201).json({ success: true, data })
      } catch (error) {
        next(error)
      }
    },

    async listAdmin(req, res, next) {
      try {
        const data = await service.listAdminConfirmations({
          status: req.query.status,
          search: req.query.search,
        })
        res.status(200).json({ success: true, data })
      } catch (error) {
        next(error)
      }
    },

    async verifyAdmin(req, res, next) {
      try {
        const data = await service.verifyConfirmation(
          req.params.id,
          req.body,
          req.adminUser?.id ?? null
        )
        res.status(200).json({ success: true, data })
      } catch (error) {
        next(error)
      }
    },

    async markUnverifiedAdmin(req, res, next) {
      try {
        const data = await service.markConfirmationUnverified(
          req.params.id,
          req.body ?? {},
          req.adminUser?.id ?? null
        )
        res.status(200).json({ success: true, data })
      } catch (error) {
        next(error)
      }
    },
  }
}
