// Only the TypeScript parser sees source. Neither Node nor Chromium executes the submitted module.
const fail = reason => { throw Object.assign(new Error('TSX: ' + reason), { code: 'MOTION_INVALID' }); };
const tags = new Set(['AbsoluteFill', 'Sequence', 'div', 'span', 'Camada']);
const numeric = new Set(['left', 'top', 'right', 'bottom', 'width', 'height', 'fontSize', 'fontWeight',
  'borderRadius', 'opacity', 'padding', 'gap', 'lineHeight', 'letterSpacing', 'scale', 'zIndex']);
const enums = {
  position: ['absolute', 'relative'], display: ['flex', 'grid', 'block'],
  alignItems: ['center', 'flex-start', 'flex-end'], justifyContent: ['center', 'flex-start', 'flex-end', 'space-between'],
  textAlign: ['center', 'left', 'right'], flexDirection: ['column', 'row'], overflow: ['hidden', 'visible'],
};

export async function compileScene(source, count = 0) {
  if (typeof source !== 'string' || !source.trim() || source.length > 2000) fail('fonte de 1 a 2000 caracteres');
  const { default: ts } = await import('typescript');
  const file = ts.createSourceFile('scene.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const statementsList = [...file.statements];
  if (statementsList.length === 2 && ts.isImportDeclaration(statementsList[0])) {
    const declaration = statementsList.shift();
    const bindings = declaration.importClause?.namedBindings;
    const permitted = new Set(['AbsoluteFill', 'Sequence', 'useCurrentFrame', 'interpolate']);
    if (!ts.isStringLiteral(declaration.moduleSpecifier) || declaration.moduleSpecifier.text !== 'remotion' ||
        declaration.importClause?.name || declaration.attributes || !bindings || !ts.isNamedImports(bindings) ||
        !bindings.elements.every(item => !item.propertyName && permitted.has(item.name.text))) fail('import não permitido');
  }
  const fn = statementsList[0];
  if (file.parseDiagnostics.length || statementsList.length !== 1 || !ts.isFunctionDeclaration(fn) ||
    !fn.body || fn.parameters.length || fn.asteriskToken || fn.typeParameters || fn.modifiers?.length !== 2 ||
    fn.modifiers[0].kind !== ts.SyntaxKind.ExportKeyword || fn.modifiers[1].kind !== ts.SyntaxKind.DefaultKeyword)
    fail('use export default function Scene() { ... }');
  let budget = 180;
  const tick = depth => { if (--budget < 0 || depth > 12) fail('expressão muito complexa'); };
  const bindings = [];
  const names = new Map();
  const literal = node => {
    if (ts.isNumericLiteral(node) && Number(node.text) <= 10000) return Number(node.text);
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand))
      return -literal(node.operand);
    fail('número literal esperado');
  };
  function expr(node, depth = 0) {
    tick(depth);
    if (ts.isParenthesizedExpression(node)) return expr(node.expression, depth + 1);
    if (ts.isIdentifier(node) && names.has(node.text)) return ['ref', names.get(node.text)];
    if (ts.isBinaryExpression(node) && ['+', '-', '*'].includes(node.operatorToken.getText(file)))
      return [node.operatorToken.getText(file), expr(node.left, depth + 1), expr(node.right, depth + 1)];
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && !node.questionDotToken) {
      const args = node.arguments;
      if (node.expression.text === 'useCurrentFrame' && args.length === 0) return ['frame'];
      if (node.expression.text === 'interpolate' && args.length === 3 && args.slice(1).every(arg =>
        ts.isArrayLiteralExpression(arg) && arg.elements.length === 2)) {
        const [a, b] = args[1].elements.map(literal);
        if (!(a < b)) fail('intervalo crescente esperado');
        return ['interpolate', expr(args[0], depth + 1), [a, b], args[2].elements.map(literal)];
      }
    }
    return literal(node);
  }
  function style(node) {
    if (!ts.isObjectLiteralExpression(node)) fail('use style={{...}}');
    const result = {};
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) fail('propriedade inválida');
      const key = prop.name.text;
      const value = prop.initializer;
      if (numeric.has(key) && !ts.isStringLiteral(value)) result[key] = expr(value);
      else if (ts.isStringLiteral(value) && (
        (['color', 'backgroundColor'].includes(key) && /^#[0-9a-f]{6}$/i.test(value.text)) ||
        (Object.hasOwn(enums, key) && enums[key].includes(value.text)) ||
        (['width','height','left','top'].includes(key) && /^(100|[0-9]{1,2})%$/.test(value.text))
      )) result[key] = value.text;
      else fail('estilo não permitido: ' + key);
    }
    return result;
  }
  const used = new Set();
  function element(node, depth = 0) {
    tick(depth);
    if (ts.isParenthesizedExpression(node)) return element(node.expression, depth + 1);
    if (ts.isJsxText(node)) return node.text.trim();
    if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) fail('elemento JSX esperado');
    const open = node.openingElement ?? node;
    const tag = open.tagName.getText(file);
    if (!tags.has(tag)) fail('elemento não permitido: ' + tag);
    const props = {};
    for (const attr of open.attributes.properties) {
      if (!ts.isJsxAttribute(attr) || !attr.initializer || !ts.isJsxExpression(attr.initializer) ||
          !attr.initializer.expression) fail('atributo não permitido');
      const key = attr.name.getText(file);
      const value = attr.initializer.expression;
      if (key === 'style' && !['Sequence','Camada'].includes(tag)) props.style = style(value);
      else if (tag === 'Sequence' && ['from','durationInFrames'].includes(key)) {
        const n = literal(value);
        if (!Number.isInteger(n) || n < (key === 'from' ? 0 : 1)) fail('tempo de sequência inválido');
        props[key] = n;
      } else if (tag === 'Camada' && key === 'index') props.index = literal(value);
      else fail('atributo não permitido: ' + key);
    }
    const children = (node.children || []).map(child => element(child, depth + 1)).filter(Boolean);
    if (tag === 'Camada') {
      if (children.length || !Number.isInteger(props.index) || props.index < 0 || props.index >= count || used.has(props.index))
        fail('índice de Camada inválido ou repetido');
      used.add(props.index);
    }
    return { tag, props, children };
  }
  const statements = fn.body.statements;
  for (const line of statements.slice(0, -1)) {
    if (!ts.isVariableStatement(line) || !(line.declarationList.flags & ts.NodeFlags.Const) || line.declarationList.declarations.length !== 1)
      fail('apenas const antes do retorno');
    const decl = line.declarationList.declarations[0];
    if (!ts.isIdentifier(decl.name) || !decl.initializer || names.has(decl.name.text) ||
        (decl.type && decl.type.kind !== ts.SyntaxKind.NumberKeyword)) fail('const numérica esperada');
    bindings.push(expr(decl.initializer));
    names.set(decl.name.text, bindings.length - 1);
  }
  const last = statements.at(-1);
  if (!last || !ts.isReturnStatement(last) || !last.expression) fail('falta return');
  const root = element(last.expression);
  if (!root || typeof root !== 'object') fail('raiz JSX esperada');
  return { bindings, root };
}

export async function compilePlan(plan) {
  if (plan?.beats.some(b => b.props?.program && b.scene === 'livre')) fail('program é reservado');
  if (!plan?.beats.some(b => b.scene === 'livre' && b.props?.codigo)) return plan;
  const beats = [];
  let total = 0;
  for (const beat of plan.beats) {
    if (beat.scene !== 'livre' || !beat.props?.codigo) { beats.push(beat); continue; }
    if ((total += beat.props.codigo.length) > 64000) fail('limite de 64000 caracteres por plano');
    const { codigo, ...props } = beat.props;
    const program = await compileScene(codigo, props.camadas?.length ?? 0);
    beats.push({ ...beat, props: { ...props, program } });
  }
  return { ...plan, beats };
}
