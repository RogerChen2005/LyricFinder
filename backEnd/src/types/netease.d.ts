import '@neteasecloudmusicapienhanced/api'

// 4.33.0 exports module/song_download_url_v1.js without its declaration.
declare module '@neteasecloudmusicapienhanced/api' {
  function song_download_url_v1(query: { id: number; cookie: string; level: string }): Promise<Response>
}
