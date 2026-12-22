const express = require('express');
const { param } = require('express-validator');
const FileController = require('../controllers/fileController');
const { authenticate } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const { handleValidation } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate);

router.post('/upload', upload.single('file'), FileController.uploadFile);
router.get('/history', FileController.getHistory);
router.get('/:id/download', [param('id').isInt({ min: 1 })], handleValidation, FileController.downloadFile);
router.delete('/:id', [param('id').isInt({ min: 1 })], handleValidation, FileController.deleteFile);

module.exports = router;
