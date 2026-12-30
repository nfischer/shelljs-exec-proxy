const origShell = require('shelljs');
const { cmdArrayAttr } = require('./common');

const isPlainObject = (val) => {
  if (typeof val !== 'object' || val === null) {
    return false;
  }
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
};

const proxyifyCmd = (t, ...cmdStart) => {
  // Create the target (or use the one passed in)
  t = t || function _t(...args) {
    const cmdArgs = args.slice();
    const execArgs = [];
    if (cmdArgs.length > 0 && typeof cmdArgs[cmdArgs.length - 1] === 'function') {
      execArgs.unshift(cmdArgs.pop());
    }
    if (cmdArgs.length > 0 && isPlainObject(cmdArgs[cmdArgs.length - 1])) {
      execArgs.unshift(cmdArgs.pop());
    }
    if (cmdArgs.some((arg) => typeof arg === 'function')) {
      throw new TypeError('Callback must be the last argument');
    }
    // Wrap all the arguments in quotes
    const newArgs = cmdStart
      .concat(cmdArgs)
      .map((x) => JSON.stringify(x));
    // Run this command in the shell
    return origShell.exec.call(this.stdout, newArgs.join(' '), ...execArgs);
  };
  // Store the list of commands, in case we have a subcommand chain
  t[cmdArrayAttr] = cmdStart;

  // Create the handler
  const handler = {
    // Don't delete reserved attributes
    deleteProperty: (target, methodName) => {
      if (methodName === cmdArrayAttr) {
        throw new Error(`Cannot delete reserved attribute '${methodName}'`);
      }
      delete target[methodName];
    },

    // Don't override reserved attributes
    set: (target, methodName, value) => {
      if (methodName === cmdArrayAttr) {
        throw new Error(`Cannot modify reserved attribute '${methodName}'`);
      }
      target[methodName] = value;
      return target[methodName];
    },

    // Always defer to `target`
    has: (target, methodName) => (methodName in target),
    ownKeys: (target) => Object.keys(target),

    // Prefer the existing attribute, otherwise return another Proxy
    get: (target, methodName) => {
      // Don't Proxy-ify these attributes, no matter what
      const noProxyifyList = ['inspect', 'valueOf'];

      // Return the attribute, either if it exists or if it's in the
      // `noProxyifyList`, otherwise return a new Proxy
      if (methodName in target || noProxyifyList.includes(methodName)) {
        return target[methodName];
      }
      return proxyifyCmd(null, ...target[cmdArrayAttr], methodName);
    },
  };

  // Each command and subcommand is a Proxy
  return new Proxy(t, handler);
};

// TODO(nate): put hooks in ShellString so that I can Proxy-ify it to allow new
// commands on the right hand side of pipes

// const OrigShellString = origShell.ShellString;
// // modify prototypes
// function ShellStringProxy(...args) {
//   return proxyifyCmd(new OrigShellString(...args));
// }
// origShell.ShellString = ShellStringProxy;

// export the modified shell
const proxifiedShell = proxyifyCmd(origShell);

// Allow access to native commands, bypassing ShellJS builtins. Useful for
// testing, but most usecases should prefer calling the proxifiedShell directly
// which prefers ShellJS builtins when available. Store this under an unusual
// name to limit the risk of name conflicts with real commands.
// eslint-disable-next-line no-underscore-dangle
proxifiedShell.__native = proxyifyCmd({});
module.exports = proxifiedShell;
