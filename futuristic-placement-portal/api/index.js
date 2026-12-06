const { appHandler } = require('../server');

module.exports = (req, res) => appHandler(req, res);
module.exports.config = {
  api: {
    bodyParser: false
  }
};
