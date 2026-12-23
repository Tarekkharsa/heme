import Foundation

/// Web requests for the kernel: plain reading, without anything that says who is asking. No
/// cookies, no redirects, 15 seconds, 256 KB.
final class Web: NSObject, URLSessionDataDelegate {
    static let most = 1 << 18, patience = 15.0
    /// Called with the status, or 0 and the reason.
    typealias Answer = (Int, Data) -> Void

    static func quiet(_ seconds: Double) -> URLSessionConfiguration {
        let c = URLSessionConfiguration.ephemeral
        c.httpCookieStorage = nil; c.httpShouldSetCookies = false; c.httpCookieAcceptPolicy = .never
        c.urlCredentialStorage = nil; c.urlCache = nil; c.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        c.timeoutIntervalForRequest = seconds
        c.waitsForConnectivity = false
        // The usual ones name the system, its version and the person's languages.
        c.httpAdditionalHeaders = ["User-Agent": "Heme", "Accept-Language": "en"]
        return c
    }

    private struct Job { var answer: Answer; var body = Data(); var why: String? }
    private var jobs: [Int: Job] = [:]
    private let line = OperationQueue()
    private lazy var session: URLSession = {
        let c = Web.quiet(Web.patience)
        c.timeoutIntervalForResource = Web.patience
        return URLSession(configuration: c, delegate: self, delegateQueue: line)
    }()
    override init() { super.init(); line.maxConcurrentOperationCount = 1 }

    func get(_ address: String, _ answer: @escaping Answer) {
        line.addOperation { [self] in
            guard let url = URL(string: address), let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http", url.host?.isEmpty == false else {
                return answer(0, Data("That is not a web address.".utf8))
            }
            let task = session.dataTask(with: url)
            jobs[task.taskIdentifier] = Job(answer: answer)
            task.resume()
        }
    }
    func drop() { line.addOperation { [self] in jobs = [:]; session.getAllTasks { $0.forEach { $0.cancel() } } } }
    func end() { line.addOperation { [self] in jobs = [:]; session.invalidateAndCancel() } }

    func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        jobs[task.taskIdentifier]?.why = "The address sends readers on to another one, and that is not followed."
        completionHandler(nil)
    }
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard var job = jobs[dataTask.taskIdentifier] else { return dataTask.cancel() }
        if job.body.count + data.count > Web.most { job.why = "The answer is larger than 256 KB."; job.body = Data(); dataTask.cancel() }
        else { jobs[dataTask.taskIdentifier] = nil; job.body.append(data) } // taken out first, so that the bytes are not copied
        jobs[dataTask.taskIdentifier] = job
    }
    func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let job = jobs.removeValue(forKey: task.taskIdentifier) else { return }
        let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
        if let why = job.why { return job.answer(0, Data(why.utf8)) }
        if let error { return job.answer(0, Data(Web.words(error).utf8)) }
        job.answer(status, job.body)
    }
    private static func words(_ e: Error) -> String {
        switch (e as? URLError)?.code {
        case .timedOut?: return "No answer within 15 seconds."
        case .notConnectedToInternet?: return "This device is offline."
        case .appTransportSecurityRequiresSecureConnection?: return "Apple's systems let apps read only https addresses."
        default: return e.localizedDescription
        }
    }
}
