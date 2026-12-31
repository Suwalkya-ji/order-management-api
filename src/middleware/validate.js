const { badRequest } = require('../errors');

function formatIssues(issues) {
  return issues.map((issue) => ({
    field: issue.path.length ? issue.path.join('.') : '(body)',
    message: issue.message,
  }));
}

/**
 * Validates req[source] against a Zod schema. The parsed (trimmed, defaulted)
 * value is stored on req.validated[source]; handlers read only from there.
 */
function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      throw badRequest('VALIDATION_ERROR', 'Request validation failed', formatIssues(result.error.issues));
    }
    req.validated = { ...req.validated, [source]: result.data };
    next();
  };
}

module.exports = { validate, formatIssues };
