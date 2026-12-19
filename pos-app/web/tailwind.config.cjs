const path = require('node:path')
module.exports = {
  content: [path.join(__dirname,'../src/**/*.{ts,tsx}'),path.join(__dirname,'pages/**/*.{ts,tsx}')],
  theme: {extend:{boxShadow:{glow:'0 18px 50px rgba(99, 102, 241, 0.22)'}}},
  plugins: [],
}
