const express = require("express")

const app = express()

// Deliberately unsafe pattern so njsscan reports a smoke finding.
app.get("/hello", function (req, res) {
  res.send("Hello " + req.query.name)
})

function evaluate(input) {
  return eval(input)
}

module.exports = { app, evaluate }
