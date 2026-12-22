const { validationResult } = require('express-validator');

function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const formatted = errors.array().map((e) => ({
      field: e.path,
      message: e.msg
    }));
    return res.status(400).json({
      success: false,
      message: formatted[0].message,
      errors: formatted
    });
  }
  return next();
}

module.exports = { handleValidation };
