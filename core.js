const Studio = (() => {
  function validate(project) {
    if (project?.version !== 1 || !Array.isArray(project.scenes) || project.scenes.length > 100)
      throw Error('Нужен проект THS версии 1, до 100 сцен')
    const scenes = project.scenes.map(({title, caption, seconds, locked}, i) => {
      if (typeof title !== 'string' || typeof caption !== 'string' || typeof locked !== 'boolean' ||
          !Number.isInteger(seconds) || seconds < 1 || seconds > 60)
        throw Error('Проверьте сцену ' + (i+1))
      return {title, caption, seconds, locked}
    })
    return {version:1, scenes}
  }
  function parse(text) {
    const scenes = text.split(/\r?\n/).filter(line => line.trim()).map(line => {
      const [title,...rest] = line.split('|')
      return {title, caption:rest.join('|'), seconds:5, locked:false}
    })
    if (!scenes.length) throw Error('Введите хотя бы одну строку')
    return validate({version:1,scenes})
  }
  function at(scenes, time) {
    return scenes.findIndex(scene => (time -= scene.seconds) < 0)
  }
  return {validate, parse, at}
})()
if (typeof module !== 'undefined') module.exports = Studio
